/*
  ui://vela/backtest-loop — Native Vela terminal progress monitor for
  quant_start_backtest_loop and quant_get_backtest_loop_info.

  Auto-polls the app-only tool `quant_loop_sync` every 12 seconds while the
  loop is active (`loop.active === true`), pausing automatically when the tab
  is hidden (`document.hidden`). Zero external network requests.
*/
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type LoopStrategyRef = {
  id: string;
  attempt: number;
  meets_every_criterion: boolean;
  score: number;
  handed_back?: boolean;
  script_id?: string | null;
  description?: string | null;
};

type LoopInfoPayload = {
  id: string;
  status: string;
  active: boolean;
  markets?: Array<{ ticker: string; timeframe: number }>;
  strategies_found?: number;
  strategies_required?: number;
  attempts?: number;
  active_seconds?: number;
  time_limit_seconds?: number;
  report_url?: string;
  status_reason?: string | null;
  summary?: string | null;
  best_strategy_id?: string | null;
  strategies?: LoopStrategyRef[];
};

type LoopResultPayload = {
  loop?: LoopInfoPayload;
  loop_id?: string;
  status?: string;
  running?: boolean;
  report_url?: string;
  error_code?: string;
  window?: string;
  resets_at?: string;
  usage_url?: string;
  upgrade_url?: string;
};

const POLL_MS = 12_000;
const USAGE_URL = "https://app.luxalgo.com/account/usage";
const UPGRADE_URL = "https://app.luxalgo.com/account/plan";
const SVG_NS = "http://www.w3.org/2000/svg";

// Official Vela Morning Star V paths (matches LuxAlgo/app logos/vela.tsx)
const VELA_V_PATHS = [
  "M0 -140L32.91 -140L77.52 -62.73L61.06 -34.24Z",
  "M161.66 -140L128.75 -140L84.14 -62.73L100.59 -34.24Z",
  "M80.83 -52.04L95.85 -26.02L80.83 0L65.81 -26.02Z",
];

const root = document.getElementById("root")!;
const app = new App(
  { name: "LuxAlgo Vela Backtest Loop", version: "1.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

let currentLoop: LoopInfoPayload | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let pollingInFlight = false;
let connected = false;

function applyTheme(theme: string | undefined) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
}

function applyDisplayMode(mode: string | undefined) {
  if (mode === "inline" || mode === "fullscreen" || mode === "pip") {
    document.documentElement.dataset.displayMode = mode;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function velaMarkSvg(): SVGSVGElement {
  const svg = svgEl("svg", { viewBox: "0 -142 161.66 148", "aria-hidden": "true" });
  const g = svgEl("g", { fill: "currentColor" });
  for (const d of VELA_V_PATHS) g.append(svgEl("path", { d }));
  svg.append(g);
  return svg;
}

function velaMark(): HTMLElement {
  const wrap = el("span", "vela-mark");
  wrap.append(velaMarkSvg());
  return wrap;
}

function externalIcon(): SVGSVGElement {
  const svg = svgEl("svg", { width: 12, height: 12, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" });
  svg.append(
    svgEl("path", {
      d: "M6.5 3.5H3.5A1.5 1.5 0 0 0 2 5v7.5A1.5 1.5 0 0 0 3.5 14H11a1.5 1.5 0 0 0 1.5-1.5v-3M9.5 2H14m0 0v4.5M14 2L7.5 8.5",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );
  return svg;
}

async function openExternal(url: string) {
  try {
    const res = await app.openLink({ url });
    if (!res.isError) return;
  } catch {
    // fall through
  }
  const openai = (window as unknown as { openai?: { openExternal?: (args: { href: string }) => void } }).openai;
  if (typeof openai?.openExternal === "function") {
    try {
      openai.openExternal({ href: url });
      return;
    } catch {
      // fall through
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function formatTf(minutes: number): string {
  if (minutes === 1440) return "1D";
  if (minutes === 10080) return "1W";
  if (minutes > 1440 && minutes % 1440 === 0) return `${minutes / 1440}D`;
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}H`;
  return `${minutes}M`;
}

function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

function statusMeta(status: string): { label: string; cls: string; live: boolean } {
  switch (status) {
    case "running":
      return { label: "Running", cls: "pos", live: true };
    case "paused_budget":
      return { label: "Paused · Usage Limit", cls: "warn", live: false };
    case "succeeded":
      return { label: "Completed", cls: "pos", live: false };
    case "timed_out":
      return { label: "Time Limit Reached", cls: "", live: false };
    case "stuck":
      return { label: "Ended Early", cls: "", live: false };
    case "cancelled":
      return { label: "Stopped", cls: "", live: false };
    case "failed":
      return { label: "Failed", cls: "neg", live: false };
    default:
      return { label: status || "Active", cls: "", live: false };
  }
}

function buildFooter(captionText: string): HTMLElement {
  const footer = el("footer", "footer");
  footer.append(el("span", undefined, captionText));
  const brand = el("span", "footer-brand");
  brand.append(velaMarkSvg(), document.createTextNode("Vela by LuxAlgo"));
  footer.append(brand);
  return footer;
}

function stopPolling() {
  if (pollTimer !== undefined) {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

function schedulePoll(delayMs = POLL_MS) {
  stopPolling();
  if (!currentLoop?.active || !currentLoop.id) return;
  if (document.hidden) return;
  pollTimer = setTimeout(() => {
    void pollOnce();
  }, delayMs);
}

async function pollOnce() {
  if (!currentLoop?.active || !currentLoop.id || pollingInFlight || document.hidden || !connected) return;
  pollingInFlight = true;
  try {
    const res = await app.callServerTool({
      name: "quant_loop_sync",
      arguments: { loop_id: currentLoop.id },
    });
    const payload = (res.structuredContent ?? {}) as LoopResultPayload;
    if (payload.loop) {
      currentLoop = payload.loop;
      renderLoop(currentLoop);
    }
  } catch {
    // Keep last known state and retry next interval unless hidden/stopped.
  } finally {
    pollingInFlight = false;
    if (currentLoop?.active && !document.hidden) {
      schedulePoll(POLL_MS);
    }
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopPolling();
    if (currentLoop) renderLoop(currentLoop);
  } else if (currentLoop?.active) {
    renderLoop(currentLoop);
    void pollOnce();
  }
});

function renderLoading() {
  root.replaceChildren();
  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(el("h1", "title", "Quant Backtest Loop"), el("span", "subline", "Loading autonomous search status"));
  left.append(block);
  topbar.append(left, el("span", "status-pill", "Loading"));
  root.append(topbar);

  const body = el("div", "content-body");
  const s1 = el("div", "skel");
  s1.style.height = "56px";
  const s2 = el("div", "skel");
  s2.style.height = "120px";
  body.append(s1, s2);
  root.append(body, buildFooter("Vela by LuxAlgo"));
}

function renderUpgrade(upgradeUrl: string, message?: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();

  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(el("h1", "title", "Autonomous Backtest Loops"), el("span", "subline", "Ultimate and Ultra Plans"));
  left.append(block);
  topbar.append(left, el("span", "status-pill", "Plan Required"));
  root.append(topbar);

  const body = el("div", "content-body");
  const box = el("div", "paywall-box");
  box.append(
    el("h2", "paywall-title", "Upgrade to run autonomous Backtest Loops"),
    el(
      "p",
      "paywall-desc",
      message ||
        "Backtest Loops run continuously on LuxAlgo's servers to write, test, and verify Pine Script® strategies against your exact criteria. Upgrade to Ultimate or Ultra to unlock them.",
    ),
  );
  const actions = el("div", "actions");
  const cta = el("button", "btn btn-primary", "Upgrade to Ultimate / Ultra");
  cta.type = "button";
  cta.append(externalIcon());
  cta.addEventListener("click", () => void openExternal(upgradeUrl));
  actions.append(cta);
  box.append(actions);
  body.append(box);
  root.append(body, buildFooter("Historical simulation, not trading advice."));
}

function renderPaywall(data: LoopResultPayload, message?: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();

  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(
    el("h1", "title", data.error_code === "usage_limit_reached" ? "Quant Usage Limit Reached" : "Out of Quant Usage"),
    el("span", "subline", "Quant Backtest Loop"),
  );
  left.append(block);
  topbar.append(left, el("span", "status-pill warn", "Usage Limit"));
  root.append(topbar);

  const body = el("div", "content-body");
  const box = el("div", "paywall-box");
  box.style.borderColor = "var(--warn-border)";
  box.append(
    el("h2", "paywall-title", "Add usage to continue running Backtest Loops"),
    el("p", "paywall-desc", message || "Add extra usage or upgrade your plan to continue running autonomous Backtest Loops."),
  );
  const actions = el("div", "actions");
  const usageBtn = el("button", "btn btn-primary", "Add Extra Usage");
  usageBtn.type = "button";
  usageBtn.append(externalIcon());
  usageBtn.addEventListener("click", () => void openExternal(data.usage_url || USAGE_URL));

  const upgradeBtn = el("button", "btn", "Upgrade Plan");
  upgradeBtn.type = "button";
  upgradeBtn.addEventListener("click", () => void openExternal(data.upgrade_url || UPGRADE_URL));

  actions.append(usageBtn, upgradeBtn);
  box.append(actions);
  body.append(box);
  root.append(body, buildFooter("Historical simulation, not trading advice."));
}

function renderError(message: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();

  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(el("h1", "title", "Quant Backtest Loop"), el("span", "subline", "Unavailable"));
  left.append(block);
  topbar.append(left, el("span", "status-pill neg", "Error"));
  root.append(topbar);

  const body = el("div", "content-body");
  const box = el("div", "paywall-box");
  box.style.borderColor = "var(--neg-border)";
  box.append(el("h2", "paywall-title", "Backtest Loop Unavailable"), el("p", "paywall-desc", message));
  body.append(box);
  root.append(body, buildFooter("Historical simulation, not trading advice."));
}

function renderLoop(loop: LoopInfoPayload) {
  root.replaceChildren();
  const meta = statusMeta(loop.status);

  // 1. Terminal Header
  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  const line = el("div", "title-line");
  line.append(el("h1", "title", "Quant Backtest Loop"));
  if (loop.markets && loop.markets.length > 0) {
    for (const m of loop.markets.slice(0, 4)) {
      line.append(el("span", "ticker-tag", `${m.ticker} · ${formatTf(m.timeframe)}`));
    }
  }
  block.append(line, el("span", "subline", `Loop ${loop.id}`));
  left.append(block);

  const right = el("div", "topbar-right");
  const statusPill = el("span", `status-pill${meta.cls ? ` ${meta.cls}` : ""}`);
  if (meta.live) statusPill.append(el("span", "live-dot"));
  statusPill.append(document.createTextNode(meta.label));
  right.append(statusPill);
  if (loop.report_url) {
    const cta = el("button", "btn btn-primary", "Open Loop Report");
    cta.type = "button";
    cta.append(externalIcon());
    cta.addEventListener("click", () => void openExternal(loop.report_url!));
    right.append(cta);
  }
  topbar.append(left, right);
  root.append(topbar);

  // 2. Telemetry Strip
  const strip = el("section", "kpi-strip");

  const c1 = el("div", "kpi-cell");
  c1.append(
    el("span", "kpi-label", "Attempts"),
    el("span", "kpi-val", loop.attempts !== undefined ? String(loop.attempts) : "Starting"),
  );

  const found = loop.strategies_found;
  const req = loop.strategies_required;
  const c2 = el("div", "kpi-cell");
  c2.append(el("span", "kpi-label", "Strategies Found"));
  const foundVal = el("span", `kpi-val${found !== undefined && req !== undefined && found >= req && req > 0 ? " tone-pos" : ""}`);
  if (found !== undefined && req !== undefined) {
    foundVal.append(document.createTextNode(String(found)), el("span", "dim", ` / ${req}`));
  } else {
    foundVal.textContent = "—";
  }
  c2.append(foundVal);

  const c3 = el("div", "kpi-cell");
  c3.append(el("span", "kpi-label", "Elapsed Time"));
  const elapsedVal = el("span", "kpi-val");
  if (loop.active_seconds !== undefined && loop.time_limit_seconds !== undefined) {
    elapsedVal.append(
      document.createTextNode(formatDuration(loop.active_seconds)),
      el("span", "dim", ` / ${formatDuration(loop.time_limit_seconds)}`),
    );
  } else {
    elapsedVal.textContent = loop.active ? "Running" : "—";
  }
  c3.append(elapsedVal);

  strip.append(c1, c2, c3);
  root.append(strip);

  // 3. Budget Progress Bar
  const pct =
    loop.active_seconds !== undefined && loop.time_limit_seconds && loop.time_limit_seconds > 0
      ? Math.min(100, Math.max(loop.active ? 4 : 0, (loop.active_seconds / loop.time_limit_seconds) * 100))
      : loop.active
        ? 8
        : 100;

  const prog = el("div", "progress-strip");
  const progHead = el("div", "progress-head");
  progHead.append(
    el("span", undefined, loop.active ? "Search time budget" : "Total search duration"),
    el("span", undefined, `${Math.round(pct)}%`),
  );
  const track = el("div", "progress-track");
  const fill = el("div", `progress-fill${loop.status === "running" ? " running" : ""}`);
  fill.style.width = `${pct.toFixed(1)}%`;
  track.append(fill);
  prog.append(progHead, track);
  root.append(prog);

  if (loop.status === "paused_budget") {
    const notice = el("div", "notice-bar");
    notice.append(
      el(
        "span",
        "notice-text",
        loop.status_reason || "This loop paused because your Quant usage reached its limit. Add extra usage to resume.",
      ),
    );
    const addBtn = el("button", "btn btn-primary btn-sm", "Add Extra Usage");
    addBtn.type = "button";
    addBtn.append(externalIcon());
    addBtn.addEventListener("click", () => void openExternal(USAGE_URL));
    notice.append(addBtn);
    root.append(notice);
  }

  // 4. Ranked Strategies Table
  const tableSection = el("section", "table-section");
  const strategies = loop.strategies ?? [];
  const head = el("div", "section-head");
  head.append(
    el("span", undefined, "Ranked Strategies"),
    el("span", undefined, strategies.length > 0 ? `Top ${Math.min(strategies.length, 10)} of ${strategies.length}` : "Waiting for backtests"),
  );
  tableSection.append(head);

  if (strategies.length > 0) {
    const list = el("ul", "strategy-list");
    for (const s of strategies.slice(0, 10)) {
      const row = el("li", "strategy-row");
      row.append(el("span", "attempt-num", `#${s.attempt}`));
      const badge = el(
        "span",
        `verdict-badge${s.meets_every_criterion ? " pass" : ""}`,
        s.meets_every_criterion ? "PASS" : `Score ${Math.round(s.score)}`,
      );
      const desc = el("span", "strategy-desc", s.description || `Candidate strategy #${s.attempt}`);
      if (s.description) desc.title = s.description;
      row.append(badge, desc);
      if (s.script_id) {
        row.append(el("span", "saved-tag", "Saved to Vela"));
      } else if (s.handed_back) {
        row.append(el("span", "saved-tag", "Selected"));
      }
      list.append(row);
    }
    tableSection.append(list);
  } else if (loop.active) {
    const empty = el("div", "empty-run");
    empty.append(el("span", "spinner"), el("span", undefined, "Quant is writing and backtesting candidate strategies on LuxAlgo's servers."));
    tableSection.append(empty);
  } else {
    const empty = el("div", "empty-run");
    empty.append(el("span", undefined, "No attempt reached a completed backtest in this loop."));
    tableSection.append(empty);
  }
  root.append(tableSection);

  if (!loop.active && loop.summary) {
    root.append(el("div", "summary-box", loop.summary));
  }

  const captionText = loop.active
    ? document.hidden
      ? "Paused while tab is hidden"
      : "Auto-refreshing every 12s · Historical simulation, not trading advice."
    : "Loop finished · Historical simulation, not trading advice.";
  root.append(buildFooter(captionText));
}

function handleResult(result: { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean }) {
  const data = (result.structuredContent ?? {}) as LoopResultPayload;
  const text = result.content?.find((c) => c.type === "text")?.text;

  if (data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage") {
    renderPaywall(data, text);
    return;
  }

  if (result.isError && text && (/account\/plan|Ultimate and Ultra|plan does not include/i.test(text) || data.upgrade_url)) {
    renderUpgrade(data.upgrade_url || UPGRADE_URL, text);
    return;
  }

  if (data.loop) {
    currentLoop = data.loop;
    renderLoop(currentLoop);
    if (currentLoop.active) schedulePoll(POLL_MS);
    else stopPolling();
    return;
  }

  if (data.loop_id) {
    const active = data.running === true || data.status === "running" || data.status === "paused_budget";
    currentLoop = {
      id: data.loop_id,
      status: data.status ?? (active ? "running" : "cancelled"),
      active,
      report_url: data.report_url,
    };
    renderLoop(currentLoop);
    if (active) schedulePoll(1500);
    else stopPolling();
    return;
  }

  if (result.isError) {
    renderError(text ?? "Could not load backtest loop.");
    return;
  }

  renderLoading();
}

renderLoading();

app.ontoolinput = () => {
  renderLoading();
};

app.ontoolresult = (result) => {
  handleResult(result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean });
};

app.onhostcontextchanged = (ctx: Partial<McpUiHostContext>) => {
  if (ctx.theme === "light" || ctx.theme === "dark") applyTheme(ctx.theme);
  if (ctx.displayMode) applyDisplayMode(ctx.displayMode);
};

window.addEventListener("vela:preview", (event) => {
  const detail = (
    event as CustomEvent<{ theme?: string; displayMode?: string; result?: Parameters<typeof handleResult>[0]; loading?: boolean }>
  ).detail;
  if (detail?.theme) applyTheme(detail.theme);
  if (detail?.displayMode) applyDisplayMode(detail.displayMode);
  if (detail?.loading) renderLoading();
  else if (detail?.result) handleResult(detail.result);
});

const legacyOutput = (window as unknown as { openai?: { toolOutput?: LoopResultPayload } }).openai?.toolOutput;
if (legacyOutput && typeof legacyOutput === "object") {
  handleResult({ structuredContent: legacyOutput });
}

void app
  .connect()
  .then(() => {
    connected = true;
    const ctx = app.getHostContext();
    if (ctx?.theme) applyTheme(ctx.theme);
    if (ctx?.displayMode) applyDisplayMode(ctx.displayMode);
    if (currentLoop?.active && currentLoop.attempts === undefined) {
      void pollOnce();
    }
  })
  .catch(() => {
    // Standalone preview without MCP host
  });
