/*
  ui://vela/backtest-loop — Live progress monitor widget for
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
  // From quant_get_backtest_loop_info / quant_loop_sync
  loop?: LoopInfoPayload;
  // From quant_start_backtest_loop
  loop_id?: string;
  status?: string;
  running?: boolean;
  report_url?: string;
  // Error / upgrade / paywall fields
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

const root = document.getElementById("root")!;
const app = new App({ name: "LuxAlgo Vela Backtest Loop", version: "1.0.0" });

let currentLoop: LoopInfoPayload | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let pollingInFlight = false;
let connected = false;

function applyTheme(theme: string | undefined) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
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

function velaMark(): HTMLElement {
  const wrap = el("div", "brand-mark");
  const svg = svgEl("svg", { width: 16, height: 16, viewBox: "0 0 20 20", fill: "none", "aria-hidden": "true" });
  const defs = svgEl("defs");
  const grad = svgEl("linearGradient", { id: "velaLoopGrad", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  grad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#818cf8" }),
    svgEl("stop", { offset: "100%", "stop-color": "#3b82f6" }),
  );
  defs.append(grad);
  svg.append(
    defs,
    svgEl("path", {
      d: "M3 4.5L10 16.5L17 4.5H13.4L10 10.6L6.6 4.5H3Z",
      fill: "url(#velaLoopGrad)",
    }),
  );
  wrap.append(svg);
  return wrap;
}

function arrowIcon(): SVGSVGElement {
  const svg = svgEl("svg", { width: 13, height: 13, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" });
  svg.append(
    svgEl("path", {
      d: "M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12",
      stroke: "currentColor",
      "stroke-width": "1.6",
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
      return { label: "Running", cls: "pill-pos", live: true };
    case "paused_budget":
      return { label: "Paused · Usage Limit", cls: "pill-warn", live: false };
    case "succeeded":
      return { label: "Completed ✓", cls: "pill-pos", live: false };
    case "timed_out":
      return { label: "Time Limit Reached", cls: "", live: false };
    case "stuck":
      return { label: "Ended Early", cls: "", live: false };
    case "cancelled":
      return { label: "Stopped", cls: "", live: false };
    case "failed":
      return { label: "Failed", cls: "pill-neg", live: false };
    default:
      return { label: status || "Active", cls: "pill-accent", live: false };
  }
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
  const header = el("div", "header");
  const titleWrap = el("div", "title-wrap");
  titleWrap.append(velaMark());
  const col = el("div", "title-col");
  col.append(el("h1", "title", "Quant Backtest Loop"), el("span", "subtitle", "Loading autonomous search status…"));
  titleWrap.append(col);
  header.append(titleWrap);
  root.append(header);

  const tel = el("div", "telemetry");
  const skelRow = el("div", "skel");
  skelRow.style.height = "52px";
  const skelBar = el("div", "skel");
  skelBar.style.height = "8px";
  tel.append(skelRow, skelBar);
  root.append(tel);
}

function renderUpgrade(upgradeUrl: string, message?: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();
  const box = el("div", "paywall");
  const head = el("div", "paywall-head");
  head.append(velaMark());
  const col = el("div", "title-col");
  col.append(
    el("h1", "paywall-title", "Autonomous Backtest Loops"),
    el("span", "subtitle", "Ultimate & Ultra Plans"),
  );
  head.append(col);

  const desc = el(
    "p",
    "paywall-desc",
    message ||
      "Backtest Loops run continuously on LuxAlgo's servers to write, test and verify Pine Script® strategies against your exact criteria. Upgrade to Ultimate or Ultra to unlock autonomous Backtest Loops.",
  );

  const actions = el("div", "actions");
  const cta = el("button", "btn btn-primary", "Upgrade to Ultimate / Ultra");
  cta.type = "button";
  cta.append(arrowIcon());
  cta.addEventListener("click", () => void openExternal(upgradeUrl));
  actions.append(cta);
  box.append(head, desc, actions);
  root.append(box);
}

function renderPaywall(data: LoopResultPayload, message?: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();
  const box = el("div", "paywall");
  box.style.borderColor = "var(--warn-border)";
  const head = el("div", "paywall-head");
  head.append(velaMark());
  const col = el("div", "title-col");
  col.append(
    el("h1", "paywall-title", data.error_code === "usage_limit_reached" ? "Quant Usage Limit Reached" : "Out of Quant Usage"),
    el("span", "subtitle", "Quant plan usage"),
  );
  head.append(col);

  const desc = el(
    "p",
    "paywall-desc",
    message || "Add extra usage or upgrade your plan to continue running autonomous Backtest Loops.",
  );

  const actions = el("div", "actions");
  const usageBtn = el("button", "btn btn-primary", "Add Extra Usage");
  usageBtn.type = "button";
  usageBtn.append(arrowIcon());
  usageBtn.addEventListener("click", () => void openExternal(data.usage_url || USAGE_URL));

  const upgradeBtn = el("button", "btn", "Upgrade Plan");
  upgradeBtn.type = "button";
  upgradeBtn.append(arrowIcon());
  upgradeBtn.addEventListener("click", () => void openExternal(data.upgrade_url || UPGRADE_URL));

  actions.append(usageBtn, upgradeBtn);
  box.append(head, desc, actions);
  root.append(box);
}

function renderError(message: string) {
  stopPolling();
  currentLoop = null;
  root.replaceChildren();
  const box = el("div", "paywall");
  box.style.borderColor = "var(--neg-border)";
  box.append(el("h1", "paywall-title", "Backtest Loop Unavailable"), el("p", "paywall-desc", message));
  root.append(box);
}

function renderLoop(loop: LoopInfoPayload) {
  root.replaceChildren();
  const meta = statusMeta(loop.status);

  // Header
  const header = el("div", "header");
  const titleWrap = el("div", "title-wrap");
  titleWrap.append(velaMark());
  const titleCol = el("div", "title-col");
  const titleRow = el("div", "title-row");
  titleRow.append(el("h1", "title", "Quant Backtest Loop"));
  if (loop.markets && loop.markets.length > 0) {
    const marketsEl = el("div", "markets");
    for (const m of loop.markets.slice(0, 4)) {
      marketsEl.append(el("span", "market-pill", `${m.ticker} · ${formatTf(m.timeframe)}`));
    }
    titleRow.append(marketsEl);
  }
  titleCol.append(titleRow, el("span", "subtitle", `Loop ${loop.id}`));
  titleWrap.append(titleCol);

  const statusPill = el("span", `pill ${meta.cls}`);
  if (meta.live) statusPill.append(el("span", "live-dot"));
  statusPill.append(document.createTextNode(meta.label));
  header.append(titleWrap, statusPill);
  root.append(header);

  // Telemetry & progress bar
  const telemetry = el("div", "telemetry");
  const statRow = el("div", "stat-row");

  const attemptsStat = el("div", "stat");
  attemptsStat.append(
    el("span", "stat-k", "Attempts"),
    el("span", "stat-v", loop.attempts !== undefined ? String(loop.attempts) : "Starting…"),
  );

  const found = loop.strategies_found;
  const req = loop.strategies_required;
  const foundStat = el("div", "stat");
  foundStat.append(el("span", "stat-k", "Strategies Found"));
  const foundVal = el("span", `stat-v${found !== undefined && req !== undefined && found >= req && req > 0 ? " pos" : ""}`);
  if (found !== undefined && req !== undefined) {
    foundVal.append(document.createTextNode(String(found)), el("span", "dim", ` / ${req}`));
  } else {
    foundVal.textContent = "—";
  }
  foundStat.append(foundVal);

  const elapsedStat = el("div", "stat");
  elapsedStat.append(el("span", "stat-k", "Elapsed Time"));
  const elapsedVal = el("span", "stat-v");
  if (loop.active_seconds !== undefined && loop.time_limit_seconds !== undefined) {
    elapsedVal.append(
      document.createTextNode(formatDuration(loop.active_seconds)),
      el("span", "dim", ` / ${formatDuration(loop.time_limit_seconds)}`),
    );
  } else {
    elapsedVal.textContent = loop.active ? "Running" : "—";
  }
  elapsedStat.append(elapsedVal);

  statRow.append(attemptsStat, foundStat, elapsedStat);
  telemetry.append(statRow);

  const pct =
    loop.active_seconds !== undefined && loop.time_limit_seconds && loop.time_limit_seconds > 0
      ? Math.min(100, Math.max(loop.active ? 4 : 0, (loop.active_seconds / loop.time_limit_seconds) * 100))
      : loop.active
        ? 8
        : 100;

  const progressWrap = el("div", "progress-wrap");
  const progressHead = el("div", "progress-head");
  progressHead.append(
    el("span", undefined, loop.active ? "Search time budget" : "Total search duration"),
    el("span", undefined, `${Math.round(pct)}%`),
  );
  const track = el("div", "progress-track");
  const fill = el("div", `progress-fill${loop.status === "running" ? " running" : ""}`);
  fill.style.width = `${pct.toFixed(1)}%`;
  track.append(fill);
  progressWrap.append(progressHead, track);
  telemetry.append(progressWrap);
  root.append(telemetry);

  // Budget paused banner
  if (loop.status === "paused_budget") {
    const banner = el("div", "banner");
    banner.append(
      el(
        "span",
        "banner-text",
        loop.status_reason || "This loop paused because your Quant usage reached its limit. Add extra usage to resume.",
      ),
    );
    const addBtn = el("button", "btn btn-primary btn-sm", "Add Extra Usage");
    addBtn.type = "button";
    addBtn.append(arrowIcon());
    addBtn.addEventListener("click", () => void openExternal(USAGE_URL));
    banner.append(addBtn);
    root.append(banner);
  }

  // Ranked top strategies
  const strategies = loop.strategies ?? [];
  const head = el("div", "section-head");
  head.append(
    el("span", undefined, "Ranked Strategies"),
    el("span", undefined, strategies.length > 0 ? `Top ${Math.min(strategies.length, 6)} of ${strategies.length}` : "Waiting for backtests"),
  );
  root.append(head);

  if (strategies.length > 0) {
    const list = el("ul", "strategy-list");
    for (const s of strategies.slice(0, 6)) {
      const row = el("li", "strategy-row");
      row.append(el("span", "attempt-num", `#${s.attempt}`));
      const badge = el(
        "span",
        `verdict-badge ${s.meets_every_criterion ? "pill-pos" : "pill-accent"}`,
        s.meets_every_criterion ? "PASS" : `Score ${Math.round(s.score)}`,
      );
      const desc = el("span", "strategy-desc", s.description || `Candidate strategy #${s.attempt}`);
      if (s.description) desc.title = s.description;
      row.append(badge, desc);
      if (s.script_id) {
        row.append(el("span", "saved-tag", "Saved ✓"));
      } else if (s.handed_back) {
        row.append(el("span", "saved-tag", "Selected"));
      }
      list.append(row);
    }
    root.append(list);
  } else if (loop.active) {
    const empty = el("div", "empty-run");
    empty.append(el("span", "spinner"), el("span", undefined, "Quant is writing and backtesting candidate strategies on LuxAlgo's servers…"));
    root.append(empty);
  } else {
    const empty = el("div", "empty-run");
    empty.append(el("span", undefined, "No attempt reached a completed backtest in this loop."));
    root.append(empty);
  }

  // Closing summary once ended
  if (!loop.active && loop.summary) {
    root.append(el("div", "summary-box", loop.summary));
  }

  // Footer
  const footer = el("div", "footer");
  const captionText = loop.active
    ? document.hidden
      ? "Paused while tab is hidden"
      : "Auto-refreshing every 12s"
    : "Loop finished · Historical simulation";
  footer.append(el("span", "caption", captionText));
  if (loop.report_url) {
    const cta = el("button", "btn btn-primary", "Open Loop Report in Vela");
    cta.type = "button";
    cta.append(arrowIcon());
    cta.addEventListener("click", () => void openExternal(loop.report_url!));
    footer.append(cta);
  }
  root.append(footer);
}

function handleResult(result: { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean }) {
  const data = (result.structuredContent ?? {}) as LoopResultPayload;
  const text = result.content?.find((c) => c.type === "text")?.text;

  if (data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage") {
    renderPaywall(data, text);
    return;
  }

  // Plan permission refusal (403 from app -> auth wrapper text with /account/plan)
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

  // Initial quant_start_backtest_loop payload (no strategies array yet)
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
};

// Preview event hook for local visual verification in headless browsers.
window.addEventListener("vela:preview", (event) => {
  const detail = (event as CustomEvent<{ theme?: string; result?: Parameters<typeof handleResult>[0]; loading?: boolean }>).detail;
  if (detail?.theme) applyTheme(detail.theme);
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
    if (currentLoop?.active && currentLoop.attempts === undefined) {
      void pollOnce();
    }
  })
  .catch(() => {
    // Standalone preview without MCP host
  });
