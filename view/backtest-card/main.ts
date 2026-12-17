/* ui://vela/backtest-card — self-contained backtest and saved script views. */
import {
  barScale, coordinates, finite, negative, sampledDrawdown, seriesPath, windowData,
  type BacktestWindow, type Maybe, type Results,
} from "./series";
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import {
  applyHostContext, button, el, formatTimeframeShort, icon, linkButton, safeUrl, svgEl, velaMark,
  UPGRADE_URL, USAGE_URL, type ToolResult, type WidgetIcon,
} from "../widget";

type PineDiagnostic = {
  code?: string;
  message?: string;
  line?: number;
  column?: number;
};

type CardPayload = {
  name?: string | null;
  script_id?: string | null;
  script_name?: string | null;
  saved?: boolean;
  saved_as?: string;
  type?: string | null;
  created?: boolean;
  valid?: boolean;
  errors?: PineDiagnostic[];
  warnings?: PineDiagnostic[];
  script?: {
    type?: string;
    title?: string | null;
    pine_version?: number | null;
    overlay?: boolean | null;
  } | null;
  market?: {
    symbol?: string;
    resolved_ticker?: string;
    source?: string;
    timeframe?: number;
    session?: string;
    history_limited?: boolean;
    max_historical_bars?: number;
  };
  symbol?: string;
  timeframe?: number | string;
  in_sample?: BacktestWindow;
  out_of_sample?: BacktestWindow | null;
  integrity_warnings?: string[];
  on_chart?: string;
  chart_url?: string | null;
  error_code?: string;
  window?: string;
  resets_at?: string;
};

const root = document.getElementById("root")!;
const app = new App(
  { name: "LuxAlgo Vela Backtest Card", version: "1.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

let activeCleanup: (() => void) | null = null;

function fmtMoney(n: number | undefined | null, signed = true): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
  const digits = abs >= 1000 ? 0 : 2;
  return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: digits })}`;
}

function fmtPct(n: number | undefined | null, signed = false, digits = 1): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  const sign = signed && n > 0 ? "+" : "";
  return `${sign}${n.toFixed(digits)}%`;
}

function fmtNum(n: number | undefined | null, digits = 2): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtInt(n: number | undefined | null): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

const tone = (value: Maybe) => !finite(value) || value === 0 ? "" : value > 0 ? "positive" : "negative";

function profitFactor(win: Results) {
  return win.noLosses ? "No losses" : fmtNum(win.m.profit_factor);
}

function clearView() {
  activeCleanup?.();
  activeCleanup = null;
  root.replaceChildren();
  root.removeAttribute("aria-busy");
}

function header(title: string, subline: string, status?: HTMLElement) {
  const bar = el("header", "topbar");
  const text = el("div", "heading");
  const h = el("h1", "", title);
  h.title = title;
  text.append(h);
  if (subline) text.append(el("div", "subline", subline));
  bar.append(velaMark(), text);
  if (status) bar.append(status);
  root.append(bar);
}

function badge(text: string, glyph?: WidgetIcon, cls = "") {
  const node = el("span", "badge " + cls, text);
  if (glyph) node.prepend(icon(glyph));
  return node;
}

function chartState(data: CardPayload) {
  switch (data.on_chart) {
    case "added": return badge("On chart", "chart", "success");
    case "updated": return badge("Chart updated", "chart", "success");
    case "queued": return badge("Chart queued", "clock", "caution");
    case "unknown": return badge("Chart unconfirmed", "warning", "caution");
    case "not_added": return badge("Not on chart", "warning", "caution");
    case "skipped": return badge("Chart skipped", "chart");
    default: return undefined;
  }
}

function sparkline(values: number[]) {
  const svg = svgEl("svg", { viewBox: "0 0 96 44", preserveAspectRatio: "none", class: "spark", "aria-hidden": "true" });
  const { points } = coordinates(values, 96, 44, 4);
  const d = seriesPath(points);
  svg.append(
    svgEl("path", { d: d + "L92 44H4Z", fill: "currentColor", opacity: .10 }),
    svgEl("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 1.6, "vector-effect": "non-scaling-stroke" }),
    svgEl("circle", { cx: 92, cy: points.at(-1)!.y, r: 2.5, fill: "currentColor" }),
  );
  return svg;
}

function addHeadline(node: HTMLElement, win: Results, split: boolean) {
  const text = el("div", fmtPct(win.returns, true, 2).length > 8 ? "headline wide" : "headline");
  const label = el("div", "window-name", win.label);
  node.setAttribute("aria-label", [win.label, "Net return " + fmtPct(win.returns, true, 2), "Net profit " + fmtMoney(win.net)].join(", "));
  if (split) label.prepend(el("i", "radio"));
  const numbers = el("div", "figures");
  numbers.append(el("strong", "", fmtPct(win.returns, true, 2)), el("span", "money", fmtMoney(win.net)));
  text.append(label, numbers);
  node.append(text);
  node.title = [win.label, win.dates, finite(win.trades) ? fmtInt(win.trades) + " trades" : ""].filter(Boolean).join(" · ");
  if (split && win.curve.length > 1) node.append(sparkline(win.curve));
}

function renderGauge(win: Results) {
  const wrap = el("div", "win-rate");
  const dial = el("div", "dial");
  const svg = svgEl("svg", { viewBox: "0 0 100 100", fill: "none", "aria-hidden": "true" });
  const arc = { cx: 50, cy: 50, r: 45, pathLength: 100, transform: "rotate(126 50 50)", "stroke-width": 6 };
  svg.append(svgEl("circle", { ...arc, stroke: "var(--border-strong)", "stroke-dasharray": "80 100" }));
  if (finite(win.winRate)) {
    svg.append(svgEl("circle", { ...arc, class: "needle", stroke: "var(--flare)",
      "stroke-dasharray": Math.max(0, Math.min(100, win.winRate)) * .8 + " 100" }));
  }
  svg.append(svgEl("circle", { ...arc, r: 37, stroke: "var(--subtle)", "stroke-width": 3, opacity: .68, "stroke-dasharray": ".35 2.15" }));
  dial.append(svg, el("strong", "", fmtPct(win.winRate)), el("span", "", "Win rate"));
  wrap.append(dial, el("span", "", fmtInt(win.trades) + (win.trades === 1 ? " trade" : " trades")));
  return wrap;
}

function metrics(win: Results) {
  const panel = el("section", "metrics");
  const list = el("dl");
  const items = [
    ["Profit factor", profitFactor(win)],
    ["Max drawdown", fmtPct(win.maxDrawdown), tone(win.maxDrawdown)],
    ["CAGR", fmtPct(win.cagr, true)],
    ["Sharpe ratio", fmtNum(win.sharpe)],
    ["Sortino ratio", fmtNum(win.sortino)],
    ["Buy & hold", fmtPct(win.b.buy_and_hold_pct, true)],
  ];
  for (const [label, value, cls] of items) {
    const pair = el("div");
    pair.append(el("dt", "", label), el("dd", cls, value));
    list.append(pair);
  }
  panel.append(renderGauge(win), list);
  return panel;
}

function empty(message: string) {
  const panel = el("div", "empty", message);
  panel.prepend(icon("chart"));
  return panel;
}

function plot(container: HTMLElement, win: Results, drawdown: boolean) {
  if (!win.curve.length) {
    container.append(empty(win.trades === 0 ? "No closed trades in this window." : "No equity samples for this window."));
    return;
  }
  const dd = sampledDrawdown(win.curve);
  const values = drawdown ? dd : win.curve;
  // Sample spacing is by closed-trade sequence, never by calendar date.
  // Adjacent changes are percentage points, not individual trade returns.
  const changes = win.curve.map((value, i) => i ? value - win.curve[i - 1]! : 0);
  const extent = Math.max(...changes.map(Math.abs));
  const histogram = !drawdown && extent > 0 && values.length > 2;
  if (histogram) container.classList.add("with-changes");
  const last = values.length - 1;
  const stage = el("div", "plot");
  const svg = svgEl("svg", { "aria-hidden": "true", width: "100%", height: "100%" });
  const axes = el("div", "axis");
  const cursor = el("div", "cursor");
  const dot = el("span", "dot");
  const tip = el("div", "tip");
  const label = drawdown ? "Sampled drawdown" : "Equity return";
  cursor.hidden = tip.hidden = true;
  tip.setAttribute("aria-hidden", "true");
  cursor.append(dot);
  stage.append(svg, axes, cursor, tip);
  stage.tabIndex = 0;
  stage.setAttribute("role", "slider");
  stage.setAttribute("aria-label", win.label + " " + label + " by closed-trade sample");
  stage.setAttribute("aria-valuemin", "1");
  stage.setAttribute("aria-valuemax", String(values.length));
  container.append(stage);

  let selected: number | null = null;
  let points: Array<{ x: number; y: number }> = [];
  const pad = 8;
  function inspect(index: number | null) {
    selected = index;
    const i = index ?? last;
    const point = points[i];
    stage.setAttribute("aria-valuenow", String(i + 1));
    stage.setAttribute("aria-valuetext", "Sample " + (i + 1) + " of " + values.length + ", " + fmtPct(values[i], true, 2) +
      (histogram && i ? ", change " + fmtNum(changes[i]) + " percentage points" : ""));
    cursor.hidden = tip.hidden = index === null || !point;
    if (index === null || !point) return;
    cursor.style.left = point.x + "px";
    dot.style.top = point.y + "px";
    tip.replaceChildren(el("div", "", "Sample " + (i + 1) + " / " + values.length),
      el("strong", "", fmtPct(values[i], true, 2) + (drawdown ? " drawdown" : " return")));
    if (finite(win.capital) && win.capital > 0) {
      const net = win.net;
      const exact = i === last && finite(net);
      const equity = exact ? win.capital + net : win.capital * (1 + win.curve[i]! / 100);
      tip.append(el("div", "", (exact || !i ? "Equity " : "Equity ≈ ") + fmtMoney(equity, false)));
    }
    if (!drawdown) tip.append(el("div", "", "Drawdown " + fmtPct(dd[i])));
    if (histogram && i) {
      const delta = changes[i]!;
      tip.append(el("div", tone(delta), "Change " + (delta > 0 ? "+" : "") + fmtNum(delta) + " pp"));
    }
    const left = point.x + tip.offsetWidth + 12 < stage.clientWidth ? point.x + 12 : point.x - tip.offsetWidth - 12;
    tip.style.left = Math.max(0, left) + "px";
  }

  function paint() {
    const width = stage.clientWidth;
    const height = stage.clientHeight - (histogram ? 35 : 0);
    if (width < 2 * pad || height < 2 * pad) return;
    const coords = coordinates(values, width, height, pad);
    points = coords.points;
    const { min, max, project } = coords;
    svg.setAttribute("viewBox", "0 0 " + width + " " + stage.clientHeight);
    const gradient = svgEl("linearGradient", { id: "ink", x1: 0, x2: 0, y1: drawdown ? 1 : 0, y2: drawdown ? 0 : 1 });
    for (const [offset, opacity] of [[0, .37], [1, .015]] as const) {
      gradient.append(svgEl("stop", { offset, "stop-color": "var(--sim)", "stop-opacity": opacity }));
    }
    svg.replaceChildren(gradient);
    axes.replaceChildren();
    const ticks = [0, min, max];
    if (max > min) ticks.push(min + (max - min) / 3, min + (max - min) * 2 / 3);
    const used: number[] = [];
    for (const tick of ticks) {
      const y = project(tick);
      if (used.some(placed => Math.abs(placed - y) < 21)) continue;
      used.push(y);
      svg.append(svgEl("line", { x1: pad, x2: width - pad, y1: y, y2: y, stroke: tick === 0 ? "var(--border-strong)" : "var(--grid)", "stroke-dasharray": tick === 0 ? "4 4" : "none" }));
      const tickLabel = tick === 0 ? "0%" : Math.abs(tick) >= 100000 ?
        (tick / 1000).toFixed(0) + "K%" : fmtPct(tick, false, max - min < 2 ? 2 : max - min < 50 ? 1 : 0);
      const tag = el("span", "", tickLabel);
      tag.style.top = y + "px";
      axes.append(tag);
    }
    for (let i = 1; i < 5; i++) {
      const x = pad + (width - 2 * pad) * i / 5;
      svg.append(svgEl("line", { x1: x, x2: x, y1: pad, y2: height - pad, stroke: "var(--grid)", "stroke-dasharray": "2 4" }));
    }
    const d = seriesPath(points);
    const y = drawdown ? project(0) : height;
    const end = points[last]!;
    svg.append(
      svgEl("path", { d: d + " L" + end.x + " " + y + " H" + pad + " Z", fill: "url(#ink)" }),
      svgEl("path", { d, stroke: "var(--sim)", "stroke-width": 2.25, fill: "none", "stroke-linejoin": "round" }),
      svgEl("circle", { cx: end.x, cy: end.y, r: 7.5, fill: "var(--sim)", opacity: .24 }),
      svgEl("circle", { cx: end.x, cy: end.y, r: 3.5, fill: "var(--fg)" }),
    );
    if (histogram) {
      const baseline = height + 18;
      const barWidth = Math.min((width - 2 * pad) / last * .72, 16);
      const bars = svgEl("g", { "aria-hidden": "true" });
      bars.append(svgEl("line", { x1: pad, x2: width - pad, y1: baseline, y2: baseline, stroke: "var(--border)" }));
      changes.forEach((delta, i) => {
        if (!delta) return;
        const h = Math.abs(delta) / extent * 16;
        bars.append(svgEl("rect", {
          x: points[i]!.x - barWidth / 2, y: delta > 0 ? baseline - h : baseline,
          width: barWidth, height: h, rx: Math.min(h / 2, 1.2),
          fill: delta > 0 ? "var(--pos)" : "var(--neg)", opacity: .78,
        }));
      });
      svg.append(bars);
      const key = el("span", "delta", "Δ pp");
      key.style.top = baseline + "px";
      key.title = "Change since the previous equity sample, in percentage points";
      axes.append(key);
    }
    inspect(selected);
  }

  function track(event: PointerEvent) {
    const x = event.clientX - stage.getBoundingClientRect().left - pad;
    inspect(Math.min(last, Math.max(0, Math.round(x / (stage.clientWidth - pad * 2) * last))));
  }
  stage.addEventListener("pointermove", track);
  stage.addEventListener("pointerdown", track);
  stage.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") inspect(null); });
  stage.addEventListener("pointercancel", () => inspect(null));
  stage.addEventListener("blur", () => inspect(null));
  stage.addEventListener("focus", () => { if (selected === null) inspect(last); });
  stage.addEventListener("keydown", e => {
    const current = selected ?? last;
    switch (e.key) {
      case "Home": inspect(0); break;
      case "End": inspect(last); break;
      case "Escape": inspect(null); break;
      case "ArrowLeft": case "ArrowDown": inspect(Math.max(0, current - 1)); break;
      case "ArrowRight": case "ArrowUp": inspect(Math.min(last, current + 1)); break;
      default: return;
    }
    e.preventDefault();
  });
  const observer = new ResizeObserver(paint);
  observer.observe(stage);
  activeCleanup = () => observer.disconnect();
  paint();
}

function bars(labels: [string, string], values: [number, number], money = false) {
  const pair = el("div", "bar-pair");
  const scale = barScale(...values);
  values.forEach((value, i) => {
    const row = el("div", "bar-row");
    const track = el("div", "track");
    const fill = el("div", "fill " + (money ? tone(value) : i ? "benchmark" : "strategy"));
    const { start, width, zero } = scale(value);
    const axis = el("i");
    axis.style.left = zero + "%";
    fill.style.left = start + "%";
    fill.style.width = width + "%";
    track.append(fill, axis);
    row.append(el("span", "", labels[i]), track, el("strong", "", money ? fmtMoney(value) : fmtPct(value, true, 2)));
    pair.append(row);
  });
  return pair;
}

function benchmark(container: HTMLElement, win: Results) {
  const bh = win.b.buy_and_hold_pct;
  if (!finite(win.returns) || !finite(bh)) {
    container.append(empty("This window has no benchmark comparison."));
    return;
  }
  const block = el("div", "benchmark-block");
  const diff = win.returns - bh;
  const comparison = el("div", "difference");
  comparison.append(el("strong", tone(diff), (diff > 0 ? "+" : "") + fmtNum(diff) + " pp"), el("span", "", "vs. buy & hold"));
  block.append(comparison, bars(["Strategy", "Buy & hold"], [win.returns, bh]));
  container.append(block);
}

function breakdown(windows: Results[]) {
  const table = el("table");
  const head = table.createTHead().insertRow();
  for (const label of ["Metric", ...windows.map(w => windows.length === 1 ? "Full period" : w.label)]) {
    const h = el("th", "", label);
    h.scope = "col";
    head.append(h);
  }
  const body = table.createTBody();
  function row(title: string, format: (win: Results) => string, optional = false) {
    const values = windows.map(format);
    if (optional && values.every(v => v === "—")) return;
    const tr = body.insertRow();
    const th = el("th", "", title);
    th.scope = "row";
    tr.append(th);
    for (const value of values) tr.append(el("td", "", value));
  }
  row("Start", w => w.b.from?.slice(0, 10) ?? "—");
  row("End", w => w.b.to?.slice(0, 10) ?? "—");
  row("Bars", w => fmtInt(w.b.bars));
  row("Starting capital", w => fmtMoney(w.capital, false));
  row("Net profit", w => fmtMoney(w.net));
  row("Net return", w => fmtPct(w.returns, true, 2));
  row("CAGR", w => fmtPct(w.cagr, true, 2));
  row("Profit factor", profitFactor);
  row("Win rate", w => fmtPct(w.winRate, false, 2));
  row("Closed trades", w => fmtInt(w.trades));
  row("Max drawdown", w => fmtPct(w.maxDrawdown, false, 2));
  row("Drawdown amount", w => fmtMoney(negative(w.b.max_drawdown ?? w.m.max_drawdown_ccy)), true);
  row("Max run-up", w => fmtPct(w.b.max_runup_pct ?? w.m.max_runup_pct, true), true);
  row("Sharpe", w => fmtNum(w.sharpe));
  row("Sortino", w => fmtNum(w.sortino));
  row("Buy & hold", w => fmtPct(w.b.buy_and_hold_pct, true, 2));
  row("Profit vs. buy & hold", w => fmtMoney(w.b.strategy_outperformance), true);
  row("Gross profit", w => fmtMoney(w.gross), true);
  row("Gross loss", w => fmtMoney(w.loss), true);
  row("Balance after closed trades", w => finite(w.capital) && finite(w.net) ? fmtMoney(w.capital + w.net, false) : "—", true);
  row("Open trades", w => fmtInt(w.b.open_trades ?? w.m.open_trades), true);
  row("Open P&L", w => fmtMoney(w.b.open_profit ?? w.m.open_profit_ccy), true);
  row("Long return", w => fmtPct(w.m.long_net_profit_pct, true), true);
  row("Short return", w => fmtPct(w.m.short_net_profit_pct, true), true);
  row("Profitable months", w => fmtPct(w.m.profitable_months_pct), true);
  row("Time in market", w => fmtPct(w.m.time_in_market_pct), true);
  return table;
}

function notices(data: CardPayload, windows: Results[]) {
  const lines: string[] = [];
  if (data.market?.history_limited) {
    const cap = data.market.max_historical_bars;
    lines.push(finite(cap) ? "Your plan limits this test to " + fmtInt(cap) + " bars." : "Your plan limits the available history.");
  }
  for (const w of windows) if (w.b.risk_halted) lines.push(w.label + " · A risk limit halted trading.");
  if (Array.isArray(data.integrity_warnings)) lines.push(...data.integrity_warnings);
  if (!lines.length) return;
  const notice = el("div", "notice");
  const messages = el("div");
  for (const line of lines) messages.append(el("div", "", line));
  notice.append(icon("warning"), messages);
  if (data.market?.history_limited) notice.append(linkButton(app, "View plans", UPGRADE_URL, false));
  root.append(notice);
}

function trades(win: Results) {
  const panel = el("div", "trade-panel");
  const { winning_trades: won, losing_trades: lost, breakeven_trades: flat } = win.m;
  if (finite(won) && finite(lost) && finite(flat) && won + lost + flat > 0) {
    const segment = el("div", "segments");
    const legend = el("div", "legend");
    for (const [label, count, cls] of [["Won", won, "positive"], ["Flat", flat, ""], ["Lost", lost, "negative"]] as const) {
      if (!count && label === "Flat") continue;
      const part = el("span", cls);
      part.style.flex = String(count);
      if (count) segment.append(part);
      const key = el("span", cls, label + " " + fmtInt(count));
      legend.append(key);
    }
    panel.append(legend, segment);
  }
  if (finite(win.gross) && finite(win.loss)) panel.append(bars(["Gross profit", "Gross loss"], [win.gross, win.loss], true));
  if (finite(win.m.avg_winning_trade_ccy) && finite(win.m.avg_losing_trade_ccy)) {
    panel.append(bars(["Avg. win", "Avg. loss"], [win.m.avg_winning_trade_ccy, -Math.abs(win.m.avg_losing_trade_ccy)], true));
  }
  return panel;
}

function renderBacktest(data: CardPayload) {
  clearView();
  const market = data.market ?? {};
  const ticker = market.resolved_ticker || market.symbol || data.symbol;
  const short = formatTimeframeShort(market.timeframe ?? data.timeframe);
  const windows = [windowData(data.in_sample!, data.out_of_sample ? "In-sample" : "Net return")];
  if (data.out_of_sample) windows.push(windowData(data.out_of_sample, "Out-of-sample"));
  const split = windows.length > 1;
  const status = chartState(data) ?? (data.saved || data.script_id ? badge("Saved to Vela", "bookmark") : undefined);
  header(data.script_name || data.name || "Strategy backtest",
    [ticker, short, market.source?.toUpperCase(), market.session].filter(Boolean).join(" · "), status);
  notices(data, windows);

  const selector = el("section", "windows" + (split ? " split" : " single hero"));
  selector.setAttribute("aria-label", "Simulated net returns");
  const toolbar = el("div", "toolbar");
  const buttons = el("div", "switch");
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "Chart view");
  const sim = el("span", "sim", "SIM");
  sim.setAttribute("aria-label", "Historical simulation");
  sim.title = "Historical simulation";
  toolbar.append(buttons, sim);
  const stage = el("section", "stage");
  const caption = el("div", "caption");
  const strip = el("div", "strip");
  const footer = el("footer");
  const detail = el("section", "details");
  detail.id = "breakdown";
  detail.hidden = true;
  const compare = button(split ? "Compare windows" : "Performance details", "outline", () => {
    detail.hidden = !detail.hidden;
    compare.setAttribute("aria-expanded", String(!detail.hidden));
  });
  compare.prepend(icon("grid"));
  compare.append(icon("chevron"));
  compare.setAttribute("aria-expanded", "false");
  compare.setAttribute("aria-controls", detail.id);
  footer.append(compare);
  const chartUrl = safeUrl(data.chart_url);
  if (chartUrl) footer.append(linkButton(app, data.saved || data.script_id ? "Open in Vela" : "Open market", chartUrl));
  const note = el("div", "note", "Historical simulation. For research only.");
  const charts = el("div", "trade-charts");
  for (const win of windows) {
    const panel = trades(win);
    if (panel.children.length) {
      panel.prepend(el("h3", "", split ? win.label : "Trade breakdown"));
      charts.append(panel);
    }
  }
  if (charts.children.length) detail.append(charts);
  detail.append(breakdown(windows));
  root.append(selector, toolbar, stage, caption, strip, footer, detail, note);

  let windowIndex = 0;
  let chartIndex = 0;
  const choices = windows.map((win, i) => {
    const node = split ? button("", "window", () => {
      if (i !== windowIndex) {
        windowIndex = i;
        update();
      }
    }) : el("div", "window");
    addHeadline(node, win, split);
    selector.append(node);
    return node;
  });
  const tabs = ["Equity", "Drawdown", "Benchmark"].map((label, i) => {
    const tab = button(label, "", () => {
      if (chartIndex !== i) {
        chartIndex = i;
        updateChart();
      }
    });
    buttons.append(tab);
    return tab;
  });
  function updateChart() {
    activeCleanup?.();
    activeCleanup = null;
    const win = windows[windowIndex]!;
    tabs.forEach((node, i) => node.setAttribute("aria-pressed", String(i === chartIndex)));
    stage.classList.remove("with-changes");
    stage.replaceChildren();
    if (chartIndex === 2) benchmark(stage, win);
    else plot(stage, win, chartIndex === 1);
    const desc = !win.curve.length && chartIndex !== 2 ? "" : chartIndex === 1 ? "Sampled drawdown" : chartIndex === 0 ?
      (stage.classList.contains("with-changes") ? "Change per sample (pp)" : "Closed-trade samples") : "Total return";
    caption.replaceChildren(el("span", "", win.dates), el("span", "", desc));
  }
  function update() {
    if (split) choices.forEach((node, i) => node.setAttribute("aria-pressed", String(i === windowIndex)));
    const win = windows[windowIndex]!;
    strip.replaceChildren(metrics(win));
    updateChart();
  }
  update();
}

function renderSavedScript(data: CardPayload) {
  clearView();
  const type = data.type || data.script?.type || "Script";
  const pine = data.script?.pine_version;
  const target = [data.symbol?.toUpperCase(), formatTimeframeShort(data.timeframe)].filter(Boolean).join(" · ");
  const saved = data.saved === true;
  const errors = Array.isArray(data.errors) ? data.errors : [];
  const warnings = Array.isArray(data.warnings) ? data.warnings : [];
  const failed = data.valid === false || errors.length > 0;
  const updated = data.saved_as === "new_version" || data.created === false;
  const meta = [type.charAt(0).toUpperCase() + type.slice(1), "Pine Script®" + (pine ? " v" + pine : ""), data.script?.overlay ? "Overlay" : ""];
  header(data.name || data.script_name || data.script?.title || "Pine Script®", meta.filter(Boolean).join(" · "), saved ? chartState(data) : undefined);
  const result = el("section", "hero script-result");
  const title = saved ? (updated ? "Version updated" : "Saved to Vela") : failed ? "Fix the script to save it" : "Couldn’t save the script";
  const lead = el("div", "result-text");
  lead.append(el("h2", "", title), el("p", "", saved ? "Indicators → My Scripts" :
    failed ? "Resolve the errors and try saving again." : data.valid ? "Validation passed. Try saving again." : "Try saving again."));
  const mark = el("div", saved ? "state-icon success" : "state-icon failure");
  mark.append(icon(saved ? "check" : "stop"));
  result.append(mark, lead);
  root.append(result);

  const steps = el("div", "steps");
  const step = (glyph: WidgetIcon, name: string, text: string, cls = "") => {
    const item = el("div", "step " + cls);
    item.append(icon(glyph), el("span", "", name), el("strong", "", text));
    steps.append(item);
  };
  step("code", "Validation", failed ? "Failed" : data.valid ? "Passed" : "Unknown", failed ? "negative" : data.valid ? "positive" : "");
  step("warning", "Warnings", Array.isArray(data.warnings) ? fmtInt(warnings.length) : "—", warnings.length ? "caution" : "");
  if (target) step("chart", "Market", target);
  else step("folder", "Save", saved ? updated ? "Updated" : "Created" : "Not saved");
  root.append(steps);
  for (const [items, kind, cls] of [[errors, "Error", "negative"], [warnings, "Warning", "caution"]] as const) {
    if (!items.length) continue;
    const diagnostics = el("details", "diagnostics");
    diagnostics.open = kind === "Error" || items.length <= 2;
    diagnostics.append(el("summary", cls, items.length + " " + kind.toLowerCase() + (items.length === 1 ? "" : "s")));
    for (const item of items) {
      const line = el("div", "diagnostic");
      const location = [item.line && "Line " + item.line, item.column && "Column " + item.column, item.code].filter(Boolean).join(" · ");
      if (location) line.append(el("code", "", location));
      line.append(el("p", "", item.message || kind));
      diagnostics.append(line);
    }
    root.append(diagnostics);
  }
  if (saved) {
    const footer = el("footer");
    if (data.script_id) {
      const id = el("details", "id");
      id.append(el("summary", "", "Script ID"), el("code", "", data.script_id));
      footer.append(id);
    }
    const chartUrl = safeUrl(data.chart_url);
    if (chartUrl) footer.append(linkButton(app, "Open in Vela", chartUrl));
    if (footer.children.length) root.append(footer);
  }
}

function renderLoading(args?: Record<string, unknown>) {
  clearView();
  const sym = typeof args?.symbol === "string" ? args.symbol.toUpperCase() : "";
  const tf = typeof args?.timeframe === "string" || typeof args?.timeframe === "number" ? formatTimeframeShort(args.timeframe) : "";
  header("Preparing results", [sym, tf].filter(Boolean).join(" · ") || "Vela by LuxAlgo", badge("Working", "clock"));
  root.setAttribute("aria-busy", "true");
  const skeleton = el("div", "skeleton hero");
  skeleton.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 5; i++) skeleton.append(el("div"));
  root.append(skeleton);
}

function renderMessage(data: CardPayload, message: string) {
  clearView();
  const limit = data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage";
  const reset = data.resets_at ? new Date(data.resets_at) : undefined;
  const windowName = data.window === "session" ? "session " : data.window === "weekly" ? "weekly " : "";
  const title = limit ? "Quant " + windowName + "usage limit reached" : "Couldn’t complete the request";
  header(title, "Vela by LuxAlgo");
  const panel = el("section", "hero script-result");
  const mark = el("div", limit ? "state-icon caution" : "state-icon failure");
  mark.append(icon(limit ? "clock" : "warning"));
  const copy = el("div", "result-text");
  if (limit && reset && Number.isFinite(reset.getTime())) {
    copy.append(el("h2", "", "Resets " + reset.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })));
  }
  copy.append(el("p", "", limit ? "Add extra usage to continue or review your plan limits." : message));
  panel.append(mark, copy);
  root.append(panel);
  if (limit) {
    const footer = el("footer");
    footer.append(linkButton(app, "View plans", UPGRADE_URL, false), linkButton(app, "Add extra usage", USAGE_URL));
    root.append(footer);
  }
}

function renderResult(result: ToolResult) {
  const data = (result.structuredContent ?? {}) as CardPayload;
  const text = Array.isArray(result.content) ? result.content.find(c => c?.type === "text")?.text : undefined;
  if (data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage") renderMessage(data, "");
  else if (data.in_sample && !result.isError) renderBacktest(data);
  else if (data.saved !== undefined || data.valid !== undefined) renderSavedScript(data);
  else renderMessage(data, text || "No results were returned. Try again.");
}

renderLoading();
app.ontoolinput = ({ arguments: args }) => renderLoading(args as Record<string, unknown> | undefined);
app.ontoolcancelled = () => renderMessage({}, "The request was cancelled.");
app.ontoolresult = result => renderResult(result as ToolResult);

app.onhostcontextchanged = applyHostContext;
window.addEventListener("vela:preview", event => {
  const detail = (event as CustomEvent<Partial<McpUiHostContext> & { result?: ToolResult; loading?: Record<string, unknown> }>).detail;
  if (!detail) return;
  applyHostContext(detail);
  if (detail.loading) renderLoading(detail.loading);
  else if (detail.result) renderResult(detail.result);
});

const legacy = (window as unknown as { openai?: { toolOutput?: CardPayload; theme?: string } }).openai;
if (legacy?.theme) applyHostContext({ theme: legacy.theme === "light" ? "light" : "dark" });
if (legacy?.toolOutput && typeof legacy.toolOutput === "object") renderResult({ structuredContent: legacy.toolOutput });
void app.connect().then(() => applyHostContext(app.getHostContext() ?? {})).catch(() => {
  // Standalone preview without an MCP host.
});
