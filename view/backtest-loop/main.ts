/*
  ui://vela/backtest-loop — Native Vela terminal progress monitor for
  quant_start_backtest_loop and quant_get_backtest_loop_info.

  Auto-polls the app-only tool `quant_loop_sync` every 12 seconds while the
  loop is active (`loop.active === true`), pausing automatically when the tab
  is hidden (`document.hidden`). Zero external network requests.
*/
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import {
  applyHostContext, el, formatTimeframeShort, icon, linkButton, safeUrl, svgEl, velaMark,
  UPGRADE_URL, USAGE_URL, type ToolResult, type WidgetIcon,
} from "../widget";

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
const root = document.getElementById("root")!;
const app = new App(
  { name: "LuxAlgo Vela Backtest Loop", version: "1.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

let currentLoop: LoopInfoPayload | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let syncing: LoopInfoPayload | null = null;
let stale = false;
let showAll = false;
let connected = false;

function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

const statuses: Record<string, [string, string, WidgetIcon | undefined]> = {
  running: ["Running", "running", undefined],
  paused_budget: ["Paused", "warn", "pause"],
  succeeded: ["Completed", "complete", "check"],
  timed_out: ["Time limit reached", "warn", "timer"],
  stuck: ["Ended early", "warn", "minus"],
  cancelled: ["Stopped", "", "minus"],
  failed: ["Failed", "error", "warning"],
};

function header(status: string, loop?: LoopInfoPayload) {
  const bar = el("header", "topbar");
  const title = el("div", "title");
  title.append(el("h1", undefined, "Quant Backtest Loop"));
  const markets = Array.isArray(loop?.markets)
    ? loop.markets.filter((m) => m?.ticker && Number.isFinite(m.timeframe))
    : [];
  if (markets.length) {
    const symbols = el("div", "markets");
    for (const m of markets) {
      const market = el("span", undefined, m.ticker);
      market.append(el("span", "tf", ` ${formatTimeframeShort(m.timeframe)}`));
      symbols.append(market);
    }
    title.append(symbols);
  }
  bar.append(velaMark(), title);
  if (status) {
    const [label, cls, glyph] = Object.hasOwn(statuses, status) ? statuses[status] : [status, "", undefined];
    const pill = el("span", `status ${cls}`);
    pill.setAttribute("role", "status");
    if (glyph) pill.append(icon(glyph, 13));
    else if (status === "running" && !stale) pill.append(el("span", "pulse"));
    pill.append(label);
    bar.append(pill);
  }
  return bar;
}

function footer(loop?: LoopInfoPayload) {
  const bar = el("footer", "footer");
  const copy = el("div", "fine");
  const meta = el("div", "meta");
  if (loop?.active) {
    const update = el("div", stale ? "warn freshness" : "freshness");
    update.append(
      icon(stale ? "warning" : "attempts", 13),
      document.hidden ? "Updates paused" : !connected ? "Last reported status" :
        stale ? "Refresh failed. Retrying in 12s." : "Updates every 12s",
    );
    meta.append(update);
  }
  if (loop) {
    const id = el("details", "loop-id");
    const toggle = el("summary", undefined, "Loop ID");
    toggle.dataset.focus = "loop-id";
    toggle.append(icon("chevron", 12));
    id.append(toggle, el("code", undefined, loop.id));
    meta.append(id);
    copy.append(meta);
  }
  copy.append(el("span", undefined, "Historical simulation, not trading advice."));
  bar.append(copy);
  const url = safeUrl(loop?.report_url);
  if (url) bar.append(linkButton(app, "Open loop report", url));
  return bar;
}

function stopPolling() {
  if (pollTimer !== undefined) {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

function schedulePoll(delayMs = POLL_MS) {
  stopPolling();
  if (!currentLoop?.active || !currentLoop.id || document.hidden || !connected) return;
  pollTimer = setTimeout(() => void pollOnce(), delayMs);
}

async function pollOnce() {
  const requested = currentLoop;
  if (!requested?.active || !requested.id || syncing === requested || document.hidden || !connected) return;
  stopPolling();
  syncing = requested;
  try {
    const res = await app.callServerTool({
      name: "quant_loop_sync",
      arguments: { loop_id: requested.id },
    });
    // A new tool result, cancellation or loading state supersedes the request.
    if (currentLoop !== requested) return;
    const payload = res.structuredContent as LoopResultPayload | undefined;
    if (res.isError || !payload?.loop || payload.loop.id !== requested.id) throw new Error("Loop status unavailable");
    showLoop(payload.loop);
  } catch {
    if (currentLoop === requested) {
      stale = true;
      renderLoop(requested);
      schedulePoll();
    }
  } finally {
    if (syncing === requested) syncing = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopPolling();
  if (currentLoop?.active) {
    renderLoop(currentLoop);
    if (!document.hidden) void pollOnce();
  }
});

function reset() {
  stopPolling();
  currentLoop = null;
  stale = false;
  showAll = false;
}

function renderLoading() {
  reset();
  const body = el("div", "hero loading");
  body.setAttribute("role", "status");
  body.append(el("span", "spinner"), "Loading loop status");
  root.replaceChildren(header(""), body);
}

function renderNotice(kind: "plan" | "usage" | "error", data: LoopResultPayload, message?: string) {
  reset();
  const body = el("section", "hero notice");
  body.setAttribute("role", "alert");
  const glyph = el("div", kind === "error" ? "notice-icon error" : "notice-icon warn");
  glyph.append(icon(kind === "plan" ? "lock" : kind === "usage" ? "pause" : "warning", 22));
  const copy = el("div", "notice-copy");
  const title = kind === "plan" ? "Backtest Loops require Ultimate or Ultra" :
    kind === "usage" ? "Quant usage limit reached" : "Loop unavailable";
  copy.append(el("h2", undefined, title));
  if (kind === "error") {
    copy.append(el("p", undefined, message || "Ask for the loop status again."));
  } else {
    const plans = safeUrl(data.upgrade_url) ?? UPGRADE_URL;
    const actions = el("div", "actions");
    if (kind === "usage") {
      const resetAt = data.resets_at ? new Date(data.resets_at) : undefined;
      const windowName = data.window === "weekly" ? "weekly " : data.window === "session" ? "session " : "";
      const desc = resetAt && Number.isFinite(resetAt.getTime())
        ? `Your ${windowName}usage resets ${resetAt.toLocaleString(undefined, {
            month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
          })}. Add extra usage to continue now.`
        : "Add extra usage or upgrade your plan to continue.";
      copy.append(el("p", undefined, desc));
      actions.append(linkButton(app, "Add extra usage", safeUrl(data.usage_url) ?? USAGE_URL), linkButton(app, "Upgrade plan", plans, false));
    } else {
      copy.append(el("p", undefined, "Quant writes and backtests strategies against your criteria on each market."));
      actions.append(linkButton(app, "Compare plans", plans));
    }
    copy.append(actions);
  }
  body.append(glyph, copy);
  root.replaceChildren(header(""), body, footer());
}

function count(value: number | undefined) {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

// The loop's strategy target and its time limit are independent. A full
// time meter never implies the target was met, or that any strategy passed.
function targetDial(loop: LoopInfoPayload) {
  const found = count(loop.strategies_found);
  const goal = count(loop.strategies_required);
  const pct = found !== undefined && goal ? Math.min(1, found / goal) : undefined;
  const dial = el("div", "dial");
  const svg = svgEl("svg", { viewBox: "0 0 110 110", fill: "none", "aria-hidden": "true" });
  const arc = { cx: 55, cy: 55, r: 49, pathLength: 100, transform: "rotate(126 55 55)" };
  svg.append(svgEl("circle", { ...arc, stroke: "var(--border-strong)", "stroke-width": 5, "stroke-dasharray": "80 100" }));
  if (pct !== undefined) {
    svg.append(svgEl("circle", {
      ...arc, stroke: "var(--flare)", "stroke-width": 5, "stroke-dasharray": `${80 * pct} 100`,
    }));
    const angle = (126 + 288 * pct) * Math.PI / 180;
    svg.append(svgEl("circle", {
      cx: 55 + 49 * Math.cos(angle), cy: 55 + 49 * Math.sin(angle),
      r: 3.5, fill: "var(--flare)", stroke: "var(--bg)", "stroke-width": 1,
    }));
  }
  svg.append(svgEl("circle", {
    ...arc, r: 42, stroke: "var(--muted)", opacity: 0.7, "stroke-width": 3.5, "stroke-dasharray": "0.42 2.08",
  }));
  const value = el("span", "fraction", String(found ?? "—"));
  if (goal) value.append(el("span", undefined, `/${goal}`));
  const label = el("span", "dial-label", "Found");
  const target = icon("target", 15);
  target.classList.add("target");
  dial.append(svg, value, label, target);
  dial.setAttribute("role", "img");
  dial.setAttribute("aria-label", found === undefined ? "Strategy count unavailable" :
    `${found}${goal ? ` of ${goal}` : ""} strategies found`);
  return dial;
}

function metric(label: string, glyph: WidgetIcon, value: string, limit?: string) {
  const metric = el("div");
  const name = el("dt", undefined, label);
  name.prepend(icon(glyph));
  const amount = el("dd", undefined, value);
  if (limit) amount.append(el("span", "limit", ` / ${limit}`));
  metric.append(name, amount);
  return metric;
}

function progress(loop: LoopInfoPayload) {
  const box = el("section", "hero progress");
  box.setAttribute("aria-label", "Loop progress");
  const body = el("div", "telemetry");
  const metrics = el("dl");
  const elapsed = count(loop.active_seconds);
  const limit = count(loop.time_limit_seconds);
  metrics.append(
    metric("Attempts", "attempts", String(count(loop.attempts) ?? "—")),
    metric("Active time", "timer", formatDuration(elapsed), limit ? formatDuration(limit) : undefined),
  );
  body.append(metrics);
  if (elapsed !== undefined && limit) {
    const percent = Math.min(100, (elapsed / limit) * 100);
    const time = el("div", "time");
    const text = percent > 0 && percent < 1 ? "<1%" : `${Math.floor(percent)}%`;
    const track = el("div", "time-track");
    track.setAttribute("aria-hidden", "true");
    const fill = el("div");
    fill.style.width = `${percent}%`;
    track.append(fill);
    time.append(track, el("span", undefined, `${text} of time used`));
    body.append(time);
  }
  box.append(targetDial(loop), body);
  return box;
}

function noticeBar(loop: LoopInfoPayload) {
  const paused = loop.status === "paused_budget";
  const bar = el("div", `notice-bar${paused ? " warn" : ""}`);
  bar.append(icon(paused ? "pause" : "warning", 16), el("span", undefined, loop.status_reason ||
    "Quant paused this loop at your usage limit. Add extra usage to resume."));
  if (paused) bar.append(linkButton(app, "Add extra usage", USAGE_URL, false));
  return bar;
}

function strategyRow(s: LoopStrategyRef, rank: number) {
  const item = el("li");
  const row = el("details", "strategy");
  const summary = el("summary");
  summary.dataset.focus = `strategy-${s.id}`;
  const passed = s.meets_every_criterion === true;
  const label = el("span", "strategy-name");
  label.append(el("strong", undefined, s.description || `Strategy from attempt ${s.attempt}`));
  const info = el("span", "strategy-meta");
  const verdict = el("span", passed ? "verdict pass" : "verdict", passed ? "Passed" : "Missed");
  verdict.prepend(icon(passed ? "check" : "minus", 12));
  info.append(verdict, el("span", "attempt", `Attempt ${s.attempt}`));
  if (s.script_id || s.handed_back) {
    const saved = el("span", "saved", s.script_id ? "Saved to Vela" : "Selected");
    saved.prepend(icon("bookmark", 12));
    info.append(saved);
  }
  label.append(info);

  // In-sample 100 can still fail on held-out data. Always show the separate verdict.
  const score = count(s.score);
  const validScore = score !== undefined && score <= 100;
  const cell = el("span", "score");
  const track = el("span", "score-track");
  track.setAttribute("aria-hidden", "true");
  if (validScore) {
    const fill = el("span", passed ? "pass" : "");
    fill.style.width = `${score}%`;
    track.append(fill);
  }
  const reading = validScore ? String(score) : "—";
  cell.append(track, el("span", undefined, reading));
  cell.setAttribute("role", "img");
  cell.setAttribute("aria-label", validScore ? `In-sample score ${reading} out of 100` : "In-sample score unavailable");
  summary.append(el("span", "rank", String(rank).padStart(2, "0")), label, cell, icon("chevron"));
  const detail = el("div", "strategy-detail");
  detail.append(
    el("p", undefined, passed
      ? "Met every criterion on all markets, including any held-out data."
      : "Missed at least one criterion across the full test."),
    el("div", "strategy-id", `Strategy ID · ${s.id}`),
  );
  row.append(summary, detail);
  item.append(row);
  return item;
}

const INLINE_ROWS = 4;

function ranking(loop: LoopInfoPayload) {
  const section = el("section", "ranking");
  const strategies = Array.isArray(loop.strategies) ? loop.strategies.filter((s) => s?.id) : [];
  if (!strategies.length) {
    const waiting = loop.active && loop.status !== "paused_budget" && !stale;
    const empty = el("div", "empty");
    const caption = waiting ? "Waiting for the first completed backtest." :
      loop.strategies?.length === 0 && !loop.strategies_found ? "No completed backtests in this loop." :
        "No strategy details available yet.";
    empty.append(waiting ? el("span", "spinner") : icon("search", 18), caption);
    section.append(empty);
    return section;
  }
  const head = el("div", "rank-head");
  head.append(el("h2", undefined, "Ranked strategies"), el("span", undefined, "In-sample score"));
  section.append(head);
  const list = el("ol");
  const limit = showAll ? strategies.length : INLINE_ROWS;
  strategies.slice(0, limit).forEach((s, index) => list.append(strategyRow(s, index + 1)));
  section.append(list);
  if (strategies.length > INLINE_ROWS) {
    const toggle = el("button", "expand", showAll ? "Show fewer" : `Show ${strategies.length - INLINE_ROWS} more`);
    toggle.type = "button";
    toggle.dataset.focus = "expand";
    toggle.setAttribute("aria-expanded", String(showAll));
    toggle.append(icon("chevron"));
    toggle.addEventListener("click", () => {
      showAll = !showAll;
      renderLoop(loop);
    });
    section.append(toggle);
  }
  return section;
}

function renderLoop(loop: LoopInfoPayload) {
  // Keep the focused control and expanded strategies through every refresh,
  // even when Quant has moved a candidate to a different rank.
  const focused = (document.activeElement as HTMLElement | null)?.dataset.focus;
  const expanded = new Set(Array.from(root.querySelectorAll("details[open] > summary"), (node) =>
    (node as HTMLElement).dataset.focus));
  const nodes = [header(loop.status, loop)];
  if (loop.attempts !== undefined || loop.strategies_required !== undefined || loop.active_seconds !== undefined) {
    nodes.push(progress(loop));
  }
  const summaryText = typeof loop.summary === "string" ? loop.summary : "";
  if (loop.status === "paused_budget" || (loop.status_reason && !summaryText.includes(loop.status_reason))) {
    nodes.push(noticeBar(loop));
  }
  nodes.push(ranking(loop));
  if (!loop.active && summaryText) {
    const summary = el("details", "summary");
    const label = el("summary", undefined, "Quant summary");
    label.dataset.focus = "summary";
    label.append(icon("chevron"));
    summary.append(label, el("p", undefined, summaryText));
    nodes.push(summary);
  }
  nodes.push(footer(loop));
  root.replaceChildren(...nodes);
  for (const control of root.querySelectorAll<HTMLElement>("[data-focus]")) {
    const key = control.dataset.focus;
    if (expanded.has(key) && control.parentElement instanceof HTMLDetailsElement) control.parentElement.open = true;
    if (focused === key) control.focus({ preventScroll: true });
  }
}

function showLoop(loop: LoopInfoPayload, delayMs = POLL_MS) {
  if (loop.id !== currentLoop?.id) showAll = false;
  currentLoop = loop;
  stale = false;
  renderLoop(loop);
  schedulePoll(delayMs);
}

function handleResult(result: ToolResult) {
  const data = (result.structuredContent ?? {}) as LoopResultPayload;
  const text = Array.isArray(result.content) ? result.content.find((c) => c?.type === "text")?.text : undefined;
  if (data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage") {
    renderNotice("usage", data, text);
  } else if (result.isError) {
    const plan = /account\/plan|Ultimate and Ultra|plan does not include/i.test(text ?? "") || data.upgrade_url;
    renderNotice(plan ? "plan" : "error", data, text);
  } else if (typeof data.loop?.id === "string" && data.loop.id) {
    showLoop(data.loop);
  } else if (typeof data.loop_id === "string" && data.loop_id) {
    const active = data.running === true || data.status === "running" || data.status === "paused_budget";
    showLoop({
      id: data.loop_id,
      status: data.status ?? (active ? "running" : "cancelled"),
      active,
      report_url: data.report_url,
    }, 1500);
  } else {
    renderNotice("error", data, text);
  }
}

renderLoading();

app.ontoolinput = renderLoading;
app.ontoolcancelled = () => renderNotice("error", {}, "The request was cancelled. Ask for the loop status to check the run.");
app.ontoolresult = (result) => handleResult(result as ToolResult);

app.onhostcontextchanged = applyHostContext;

window.addEventListener("vela:preview", (event) => {
  const detail = (
    event as CustomEvent<Partial<McpUiHostContext> & { result?: ToolResult; loading?: boolean }>
  ).detail;
  if (!detail) return;
  applyHostContext(detail);
  if (detail.loading) renderLoading();
  else if (detail.result) handleResult(detail.result);
});

const legacy = (window as unknown as { openai?: { toolOutput?: LoopResultPayload; theme?: string } }).openai;
if (legacy?.theme) applyHostContext({ theme: legacy.theme === "light" ? "light" : "dark" });
if (legacy?.toolOutput && typeof legacy.toolOutput === "object") handleResult({ structuredContent: legacy.toolOutput });

void app
  .connect()
  .then(() => {
    connected = true;
    applyHostContext(app.getHostContext() ?? {});
    if (currentLoop?.active) {
      renderLoop(currentLoop);
      if (currentLoop.attempts === undefined) void pollOnce();
      else schedulePoll();
    }
  })
  .catch(() => {
    // Standalone preview without MCP host
  });
