/*
  ui://vela/backtest-card — Self-contained MCP App widget for
  quant_backtest_script and quant_save_script.

  Renders four clean states with zero external network requests:
    1. Backtest summary card (normalized % equity curve IS + optional OOS,
       6 KPI tiles, held-out OOS strip, "Open on Vela Chart →" CTA).
    2. Saved script / indicator card (Pine v6 lint status, My Scripts badge,
       live chart badge, "Open on Vela Chart →" CTA).
    3. Out-of-usage paywall card (Add Extra Usage + Upgrade Plan links).
    4. Loading skeleton (pre-populated from tool input symbol/timeframe).

  Zero raw OHLCV prices are ever displayed.
*/
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";

type BacktestStats = {
  from?: string;
  to?: string;
  bars?: number;
  initial_capital?: number;
  net_profit?: number;
  gross_profit?: number;
  gross_loss?: number;
  cagr_pct?: number;
  max_drawdown?: number;
  max_drawdown_pct?: number;
  sharpe_ratio?: number;
  sortino_ratio?: number;
  buy_and_hold_pct?: number;
  closed_trades?: number;
  open_trades?: number;
};

type BacktestWindow = {
  metrics?: Record<string, number | null>;
  backtest?: BacktestStats;
  equity_curve_pct?: number[];
};

type PineDiagnostic = {
  code?: string;
  message?: string;
  line?: number;
  column?: number;
};

type CardPayload = {
  // Backtest fields
  id?: string;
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
  on_chart_as?: string;
  chart_url?: string | null;
  // Error / paywall fields
  error_code?: string;
  window?: string;
  resets_at?: string;
  usage_url?: string;
  upgrade_url?: string;
};

const USAGE_URL = "https://app.luxalgo.com/account/usage";
const UPGRADE_URL = "https://app.luxalgo.com/account/plan";
const SVG_NS = "http://www.w3.org/2000/svg";

const root = document.getElementById("root")!;
const app = new App({ name: "LuxAlgo Vela Backtest Card", version: "1.0.0" });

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
  const grad = svgEl("linearGradient", { id: "velaGrad", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
  grad.append(
    svgEl("stop", { offset: "0%", "stop-color": "#818cf8" }),
    svgEl("stop", { offset: "100%", "stop-color": "#3b82f6" }),
  );
  defs.append(grad);
  svg.append(
    defs,
    svgEl("path", {
      d: "M3 4.5L10 16.5L17 4.5H13.4L10 10.6L6.6 4.5H3Z",
      fill: "url(#velaGrad)",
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

function formatTimeframeShort(tf: number | string | undefined): string {
  if (tf === undefined || tf === null) return "";
  if (typeof tf === "string") return tf.trim().toUpperCase();
  if (tf === 1440) return "1D";
  if (tf === 10080) return "1W";
  if (tf > 1440 && tf % 1440 === 0) return `${tf / 1440}D`;
  if (tf >= 60 && tf % 60 === 0) return `${tf / 60}H`;
  return `${tf}M`;
}

function fmtMoney(n: number | undefined | null, signed = true): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "";
  const abs = Math.abs(n);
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

function buildEquityCurveSvg(
  isCurveRaw: number[] | undefined,
  oosCurveRaw: number[] | undefined,
): { svg: SVGSVGElement; finalPct: number; hasOos: boolean } | null {
  const isPoints = (isCurveRaw ?? []).filter((v) => Number.isFinite(v));
  const oosRaw = (oosCurveRaw ?? []).filter((v) => Number.isFinite(v));
  if (isPoints.length < 2) return null;

  const endIs = isPoints[isPoints.length - 1]!;
  // If OOS starts near 0%, chain it onto the end of IS so the equity curve flows continuously across the split.
  const hasOos = oosRaw.length >= 2;
  const oosPoints = hasOos
    ? Math.abs(oosRaw[0]!) < 0.05
      ? oosRaw.map((v) => ((1 + endIs / 100) * (1 + v / 100) - 1) * 100)
      : oosRaw
    : [];

  // Combine without duplicating the seam point if chained.
  const combined = hasOos ? [...isPoints, ...oosPoints.slice(1)] : isPoints;
  const totalCount = combined.length;
  const splitIndex = isPoints.length - 1;
  const finalPct = combined[combined.length - 1]!;

  const W = 600;
  const H = 128;
  const padL = 6;
  const padR = 54;
  const padT = 16;
  const padB = 10;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let minV = Math.min(0, ...combined);
  let maxV = Math.max(0, ...combined);
  if (maxV - minV < 0.5) {
    maxV += 1;
    minV -= 1;
  }
  const margin = (maxV - minV) * 0.1;
  minV -= margin;
  maxV += margin;

  const xOf = (idx: number) => padL + (totalCount <= 1 ? 0 : (idx / (totalCount - 1)) * plotW);
  const yOf = (val: number) => padT + ((maxV - val) / (maxV - minV)) * plotH;

  const positive = finalPct >= 0;
  const strokeColor = positive ? "var(--pos)" : "var(--neg)";
  const gradId = `eqGrad_${positive ? "pos" : "neg"}`;

  const svg = svgEl("svg", {
    class: "curve-svg",
    viewBox: `0 0 ${W} ${H}`,
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": `Normalized equity curve ending at ${fmtPct(finalPct, true)}`,
  });

  const defs = svgEl("defs");
  const grad = svgEl("linearGradient", { id: gradId, x1: "0", y1: "0", x2: "0", y2: "1" });
  grad.append(
    svgEl("stop", { offset: "0%", "stop-color": positive ? "#22c55e" : "#ef4444", "stop-opacity": "0.28" }),
    svgEl("stop", { offset: "100%", "stop-color": positive ? "#22c55e" : "#ef4444", "stop-opacity": "0.0" }),
  );
  defs.append(grad);
  svg.append(defs);

  // Shaded OOS region
  if (hasOos) {
    const splitX = xOf(splitIndex);
    svg.append(
      svgEl("rect", {
        x: splitX.toFixed(1),
        y: padT,
        width: Math.max(0, padL + plotW - splitX).toFixed(1),
        height: plotH,
        fill: "var(--oos-fill)",
        rx: 4,
      }),
    );
  }

  // Horizontal gridlines (0 always; top/bottom only when spaced far enough from 0 to avoid overlapping labels)
  const zeroY = yOf(0);
  const candidateTicks = [maxV - margin * 0.5, 0, minV + margin * 0.5];
  const ticks = candidateTicks.filter((tVal) => Math.abs(tVal) < 1e-6 || Math.abs(yOf(tVal) - zeroY) >= 18);
  for (const tVal of ticks) {
    const y = yOf(tVal);
    const isZero = Math.abs(tVal) < 1e-6;
    svg.append(
      svgEl("line", {
        x1: padL,
        x2: padL + plotW,
        y1: y.toFixed(1),
        y2: y.toFixed(1),
        stroke: isZero ? "var(--zero-line)" : "var(--grid-line)",
        "stroke-width": isZero ? 1.1 : 1,
        ...(isZero ? { "stroke-dasharray": "4 4" } : {}),
      }),
    );
    const label = svgEl("text", {
      x: padL + plotW + 7,
      y: (y + 3.5).toFixed(1),
      fill: isZero ? "var(--muted)" : "var(--subtle)",
      "font-size": 10,
      "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
    });
    label.textContent = fmtPct(tVal, true, Math.abs(tVal) >= 10 ? 0 : 1);
    svg.append(label);
  }

  // Build path helper
  const linePath = (startIdx: number, endIdx: number): string => {
    const parts: string[] = [];
    for (let i = startIdx; i <= endIdx; i++) {
      parts.push(`${i === startIdx ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(combined[i]!).toFixed(1)}`);
    }
    return parts.join(" ");
  };

  // Area fill under whole curve to baseline (bottom of plot or zero line)
  const fullLine = linePath(0, totalCount - 1);
  const areaD = `${fullLine} L${xOf(totalCount - 1).toFixed(1)},${zeroY.toFixed(1)} L${xOf(0).toFixed(1)},${zeroY.toFixed(1)} Z`;
  svg.append(svgEl("path", { d: areaD, fill: `url(#${gradId})` }));

  // IS stroke
  svg.append(
    svgEl("path", {
      d: linePath(0, splitIndex),
      fill: "none",
      stroke: strokeColor,
      "stroke-width": 2.1,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );

  // OOS stroke + IS/OOS divider
  if (hasOos) {
    const splitX = xOf(splitIndex);
    svg.append(
      svgEl("line", {
        x1: splitX.toFixed(1),
        x2: splitX.toFixed(1),
        y1: padT - 4,
        y2: padT + plotH,
        stroke: "var(--oos-stroke)",
        "stroke-width": 1.2,
        "stroke-dasharray": "3 3",
      }),
    );
    const isTag = svgEl("text", {
      x: (splitX - 6).toFixed(1),
      y: padT - 6,
      "text-anchor": "end",
      fill: "var(--subtle)",
      "font-size": 9.5,
      "font-weight": 700,
      "letter-spacing": "0.06em",
    });
    isTag.textContent = "IN-SAMPLE";
    const oosTag = svgEl("text", {
      x: (splitX + 6).toFixed(1),
      y: padT - 6,
      "text-anchor": "start",
      fill: "#818cf8",
      "font-size": 9.5,
      "font-weight": 700,
      "letter-spacing": "0.06em",
    });
    oosTag.textContent = "OOS";
    svg.append(isTag, oosTag);

    svg.append(
      svgEl("path", {
        d: linePath(splitIndex, totalCount - 1),
        fill: "none",
        stroke: "#818cf8",
        "stroke-width": 2.2,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
  }

  // Terminal highlight dot
  const endX = xOf(totalCount - 1);
  const endY = yOf(finalPct);
  const dotColor = hasOos ? "#818cf8" : strokeColor;
  svg.append(
    svgEl("circle", { cx: endX.toFixed(1), cy: endY.toFixed(1), r: 5.5, fill: dotColor, opacity: 0.24 }),
    svgEl("circle", { cx: endX.toFixed(1), cy: endY.toFixed(1), r: 3, fill: dotColor }),
  );

  return { svg, finalPct, hasOos };
}

function renderLoading(args?: Record<string, unknown>) {
  root.replaceChildren();
  const sym = typeof args?.symbol === "string" ? args.symbol.toUpperCase() : "";
  const tf = args?.timeframe !== undefined ? formatTimeframeShort(args.timeframe as string | number) : "";
  const isBacktest = Boolean(sym || args?.out_of_sample_pct !== undefined);
  const name = typeof args?.name === "string" && args.name.trim() ? args.name.trim() : isBacktest ? "Running Vela Backtest" : "Saving Pine Script® to Vela";

  const header = el("div", "header");
  const titleWrap = el("div", "title-wrap");
  titleWrap.append(velaMark());
  const col = el("div", "title-col");
  const row = el("div", "title-row");
  row.append(el("h1", "title", name));
  if (sym) row.append(el("span", "market-pill", [sym, tf].filter(Boolean).join(" · ")));
  col.append(row, el("span", "subtitle", isBacktest ? "Executing strategy in Vela sandbox…" : "Linting and saving to My Scripts…"));
  titleWrap.append(col);
  header.append(titleWrap);
  root.append(header);

  if (isBacktest) {
    const well = el("div", "chart-well");
    const chartSkel = el("div", "skel");
    chartSkel.style.height = "158px";
    well.append(chartSkel);
    root.append(well);

    const grid = el("div", "kpi-grid");
    for (let i = 0; i < 6; i++) {
      const kpi = el("div", "kpi");
      const a = el("div", "skel");
      a.style.height = "11px";
      a.style.width = "55%";
      const b = el("div", "skel");
      b.style.height = "20px";
      b.style.width = "75%";
      b.style.marginTop = "4px";
      kpi.append(a, b);
      grid.append(kpi);
    }
    root.append(grid);
  } else {
    const body = el("div", "save-body");
    const line1 = el("div", "skel");
    line1.style.height = "16px";
    line1.style.width = "65%";
    const line2 = el("div", "skel");
    line2.style.height = "44px";
    body.append(line1, line2);
    root.append(body);
  }
}

function renderPaywall(data: CardPayload, text?: string) {
  root.replaceChildren();
  const isLimit = data.error_code === "usage_limit_reached";
  const box = el("div", "paywall");
  const head = el("div", "paywall-head");
  head.append(velaMark());
  const col = el("div", "title-col");
  col.append(
    el("h1", "paywall-title", isLimit ? "Quant Usage Limit Reached" : "Out of Quant Usage"),
    el("span", "subtitle", data.window ? `${data.window === "session" ? "Session" : "Weekly"} quota reached` : "Quant plan usage"),
  );
  head.append(col);

  const resetText = data.resets_at ? ` Resets ${new Date(data.resets_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.` : "";
  const desc = el(
    "p",
    "paywall-desc",
    text && !/USAGE_LIMIT_REACHED/.test(text)
      ? text
      : `You have reached your included Quant usage on your LuxAlgo plan.${resetText} Add extra usage or upgrade your plan to keep running backtests and saving scripts.`,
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
  root.replaceChildren();
  const box = el("div", "save-body");
  box.style.borderColor = "var(--neg-border)";
  const title = el("h1", "title", "Action Could Not Complete");
  const desc = el("p", "paywall-desc", message || "An unexpected error occurred.");
  box.append(title, desc);
  root.append(box);
}

function renderBacktest(data: CardPayload) {
  root.replaceChildren();
  const market = data.market ?? {};
  const isWin = data.in_sample!;
  const isBt = isWin.backtest ?? {};
  const isMetrics = isWin.metrics ?? {};
  const oosWin = data.out_of_sample ?? null;
  const oosBt = oosWin?.backtest ?? null;
  const oosMetrics = oosWin?.metrics ?? null;

  const ticker = market.resolved_ticker || market.symbol || "Strategy";
  const tfShort = formatTimeframeShort(market.timeframe);
  const src = market.source ? market.source.toUpperCase() : "";
  const titleText = data.script_name || `${ticker} Strategy`;

  // Header
  const header = el("div", "header");
  const titleWrap = el("div", "title-wrap");
  titleWrap.append(velaMark());
  const titleCol = el("div", "title-col");
  const titleRow = el("div", "title-row");
  const h1 = el("h1", "title", titleText);
  h1.title = titleText;
  titleRow.append(h1);
  const pillParts = [ticker, tfShort, src].filter(Boolean);
  if (pillParts.length) titleRow.append(el("span", "market-pill", pillParts.join(" · ")));

  const fromDate = isBt.from?.slice(0, 10) ?? "";
  const toDate = (oosBt?.to ?? isBt.to)?.slice(0, 10) ?? "";
  const totalBars = (isBt.bars ?? 0) + (oosBt?.bars ?? 0);
  const subParts = [
    fromDate && toDate ? `${fromDate} → ${toDate}` : "",
    totalBars ? `${fmtInt(totalBars)} bars` : "",
    market.session ? `${market.session} hours` : "",
  ].filter(Boolean);
  titleCol.append(titleRow);
  if (subParts.length) titleCol.append(el("span", "subtitle", subParts.join(" · ")));
  titleWrap.append(titleCol);

  const badges = el("div", "badges");
  if (data.on_chart === "added" || data.on_chart === "updated") {
    const livePill = el("span", "pill pill-pos");
    livePill.append(el("span", "live-dot"), document.createTextNode("Live on Chart"));
    badges.append(livePill);
  } else if (data.on_chart === "queued") {
    badges.append(el("span", "pill pill-warn", "Queued for Chart"));
  }
  if (data.saved || data.script_id) {
    badges.append(el("span", "pill pill-accent", "Saved to Vela ✓"));
  }
  header.append(titleWrap, badges);
  root.append(header);

  // Equity curve well
  const curve = buildEquityCurveSvg(isWin.equity_curve_pct, oosWin?.equity_curve_pct);
  const netProfit = isBt.net_profit;
  const initCap = isBt.initial_capital;
  const isReturnPct =
    typeof netProfit === "number" && typeof initCap === "number" && initCap > 0 ? (netProfit / initCap) * 100 : null;
  const headlinePct = curve ? curve.finalPct : isReturnPct;

  const well = el("div", "chart-well");
  const chartTop = el("div", "chart-top");
  const chartMeta = el("div", "chart-meta");
  chartMeta.append(el("span", undefined, "Normalized Equity (%)"));
  if (curve?.hasOos) {
    const isLegend = el("span", "legend-chip");
    const sw1 = el("span", "legend-swatch");
    sw1.style.background = curve.finalPct >= 0 ? "var(--pos)" : "var(--neg)";
    isLegend.append(sw1, document.createTextNode("IS"));
    const oosLegend = el("span", "legend-chip");
    const sw2 = el("span", "legend-swatch");
    sw2.style.background = "#818cf8";
    oosLegend.append(sw2, document.createTextNode("OOS"));
    chartMeta.append(isLegend, oosLegend);
  }
  chartTop.append(chartMeta);
  if (headlinePct !== null && headlinePct !== undefined) {
    const retBadge = el("span", `return-badge ${headlinePct >= 0 ? "pill-pos" : "pill-neg"}`, fmtPct(headlinePct, true));
    chartTop.append(retBadge);
  }
  well.append(chartTop);
  if (curve) {
    well.append(curve.svg);
  }
  root.append(well);

  // 6-tile KPI grid (In-Sample headline metrics)
  const pf = isMetrics.profit_factor;
  const winRate = isMetrics.win_rate_pct;
  const maxDdPct = isBt.max_drawdown_pct ?? isMetrics.max_drawdown_pct;
  const maxDdSigned = typeof maxDdPct === "number" ? -Math.abs(maxDdPct) : null;
  const closedTrades = isBt.closed_trades ?? isMetrics.closed_trades;
  const sharpe = isBt.sharpe_ratio;

  const kpis: Array<{ label: string; value: string; sub: string; tone?: "pos" | "neg" | "warn" }> = [
    {
      label: "Net Profit",
      value: fmtMoney(netProfit, true),
      sub: isReturnPct !== null ? `${fmtPct(isReturnPct, true)} return` : `Cap ${fmtMoney(initCap, false)}`,
      tone: typeof netProfit === "number" ? (netProfit >= 0 ? "pos" : "neg") : undefined,
    },
    {
      label: "Profit Factor",
      value: pf !== null && pf !== undefined ? fmtNum(pf, 2) : "—",
      sub: typeof isBt.cagr_pct === "number" ? `CAGR ${fmtPct(isBt.cagr_pct, true)}` : "In-sample ratio",
      tone: typeof pf === "number" ? (pf >= 1.5 ? "pos" : pf < 1 ? "neg" : undefined) : undefined,
    },
    {
      label: "Max Drawdown",
      value: maxDdSigned !== null ? fmtPct(maxDdSigned, false) : "—",
      sub: typeof isBt.max_drawdown === "number" ? `-${fmtMoney(Math.abs(isBt.max_drawdown), false)}` : "Peak-to-trough",
      tone: typeof maxDdPct === "number" ? (Math.abs(maxDdPct) > 20 ? "neg" : "warn") : undefined,
    },
    {
      label: "Win Rate",
      value: winRate !== null && winRate !== undefined ? fmtPct(winRate, false) : "—",
      sub: typeof isBt.sortino_ratio === "number" ? `Sortino ${fmtNum(isBt.sortino_ratio, 2)}` : "Winning trades",
    },
    {
      label: "Closed Trades",
      value: fmtInt(closedTrades),
      sub: typeof isBt.open_trades === "number" ? `${fmtInt(isBt.open_trades)} open` : "Executed",
    },
    {
      label: "Sharpe Ratio",
      value: sharpe !== null && sharpe !== undefined ? fmtNum(sharpe, 2) : "—",
      sub: typeof isBt.buy_and_hold_pct === "number" ? `B&H ${fmtPct(isBt.buy_and_hold_pct, true)}` : "Risk-adjusted",
      tone: typeof sharpe === "number" ? (sharpe >= 1.2 ? "pos" : sharpe < 0 ? "neg" : undefined) : undefined,
    },
  ];

  const grid = el("div", "kpi-grid");
  for (const item of kpis) {
    const tile = el("div", "kpi");
    tile.append(
      el("span", "kpi-label", item.label),
      el("span", `kpi-value${item.tone ? ` ${item.tone}` : ""}`, item.value),
      el("span", "kpi-sub", item.sub),
    );
    grid.append(tile);
  }
  root.append(grid);

  // Held-out (OOS) strip
  if (oosWin && oosBt) {
    const strip = el("div", "oos-strip");
    const oosHead = el("div", "oos-head");
    oosHead.append(el("span", "oos-title", "Held-Out (OOS)"));
    const oosDates = [oosBt.from?.slice(0, 10), oosBt.to?.slice(0, 10)].filter(Boolean).join(" → ");
    if (oosDates) oosHead.append(el("span", "subtitle", `${oosDates} · ${fmtInt(oosBt.closed_trades)} trades`));

    const oosMetricsEl = el("div", "oos-metrics");
    const oosPf = oosMetrics?.profit_factor;
    const oosDd = oosBt.max_drawdown_pct ?? oosMetrics?.max_drawdown_pct;
    const items: Array<{ k: string; v: string; cls?: string }> = [
      {
        k: "OOS Net Profit",
        v: fmtMoney(oosBt.net_profit, true),
        cls: typeof oosBt.net_profit === "number" ? (oosBt.net_profit >= 0 ? "pos" : "neg") : undefined,
      },
      {
        k: "OOS Profit Factor",
        v: oosPf !== null && oosPf !== undefined ? fmtNum(oosPf, 2) : "—",
        cls: typeof oosPf === "number" ? (oosPf >= 1.3 ? "pos" : oosPf < 1 ? "neg" : undefined) : undefined,
      },
      {
        k: "OOS Max DD",
        v: typeof oosDd === "number" ? fmtPct(-Math.abs(oosDd), false) : "—",
        cls: typeof oosDd === "number" ? "warn" : undefined,
      },
      {
        k: "Buy & Hold",
        v: fmtPct(oosBt.buy_and_hold_pct, true),
      },
    ];
    for (const m of items) {
      const col = el("div", "oos-item");
      col.append(el("span", "oos-k", m.k), el("span", `oos-v${m.cls ? ` ${m.cls}` : ""}`, m.v));
      oosMetricsEl.append(col);
    }
    strip.append(oosHead, oosMetricsEl);
    root.append(strip);
  }

  // Optional integrity warnings or history cap notice
  if ((data.integrity_warnings && data.integrity_warnings.length > 0) || market.history_limited) {
    const notice = el("div", "notice");
    const parts: string[] = [];
    if (market.history_limited) {
      parts.push(`History capped at ${fmtInt(market.max_historical_bars)} bars on your current plan.`);
    }
    if (data.integrity_warnings?.length) {
      parts.push(...data.integrity_warnings.slice(0, 2));
    }
    notice.append(el("span", "notice-text", parts.join(" ")));
    if (market.history_limited) {
      const upg = el("button", "btn btn-sm", "Upgrade");
      upg.type = "button";
      upg.addEventListener("click", () => void openExternal(data.upgrade_url || UPGRADE_URL));
      notice.append(upg);
    }
    root.append(notice);
  }

  // Footer
  const footer = el("div", "footer");
  footer.append(el("span", "caption", "Historical simulation, not trading advice."));
  if (data.chart_url) {
    const cta = el("button", "btn btn-primary", "Open on Vela Chart");
    cta.type = "button";
    cta.append(arrowIcon());
    cta.addEventListener("click", () => void openExternal(data.chart_url!));
    footer.append(cta);
  }
  root.append(footer);
}

function renderSavedScript(data: CardPayload) {
  root.replaceChildren();
  const name = data.name || data.script_name || data.script?.title || "Pine Script®";
  const rawType = data.type || data.script?.type || "script";
  const typeLabel = rawType.charAt(0).toUpperCase() + rawType.slice(1);
  const pineVer = data.script?.pine_version ?? 6;
  const valid = data.valid === true;
  const saved = data.saved === true;

  // Header
  const header = el("div", "header");
  const titleWrap = el("div", "title-wrap");
  titleWrap.append(velaMark());
  const titleCol = el("div", "title-col");
  const titleRow = el("div", "title-row");
  const h1 = el("h1", "title", name);
  h1.title = name;
  titleRow.append(h1, el("span", "market-pill", typeLabel));
  titleCol.append(
    titleRow,
    el(
      "span",
      "subtitle",
      saved ? "Saved to Indicators → My Scripts in your Vela account" : "Lint check did not pass — nothing was saved",
    ),
  );
  titleWrap.append(titleCol);

  const badges = el("div", "badges");
  badges.append(el("span", `pill ${valid ? "pill-pos" : "pill-neg"}`, valid ? `Pine v${pineVer} Valid ✓` : "Lint Failed"));
  if (saved) {
    badges.append(el("span", "pill pill-accent", data.created === false ? "Updated in My Scripts ✓" : "Saved to My Scripts ✓"));
  }
  if (data.on_chart === "added" || data.on_chart === "updated") {
    const livePill = el("span", "pill pill-pos");
    livePill.append(el("span", "live-dot"), document.createTextNode("Live on Chart"));
    badges.append(livePill);
  } else if (data.on_chart === "queued") {
    badges.append(el("span", "pill pill-warn", "Queued for Chart"));
  }
  header.append(titleWrap, badges);
  root.append(header);

  const body = el("div", "save-body");
  if (!valid && data.errors && data.errors.length > 0) {
    const ul = el("ul", "diag-list");
    for (const err of data.errors.slice(0, 5)) {
      const li = el("li", "diag-item");
      const where = err.line !== undefined ? `L${err.line}${err.column !== undefined ? `:${err.column}` : ""} ` : "";
      li.append(el("span", "diag-code mono", `${where}${err.code ?? "ERROR"}`), document.createTextNode(err.message ?? ""));
      ul.append(li);
    }
    body.append(ul);
  } else {
    const grid = el("div", "save-meta-grid");
    const c1 = el("div", "save-cell");
    c1.append(el("span", "oos-k", "Script Type"), el("span", "oos-v", `${typeLabel}${data.script?.overlay ? " · Overlay" : ""}`));

    const c2 = el("div", "save-cell");
    c2.append(el("span", "oos-k", "Script ID"), el("span", "oos-v mono", data.script_id ?? "—"));

    const c3 = el("div", "save-cell");
    const target = [data.symbol?.toUpperCase(), formatTimeframeShort(data.timeframe)].filter(Boolean).join(" · ");
    c3.append(el("span", "oos-k", target ? "Chart Target" : "Destination"), el("span", "oos-v", target || "My Scripts"));

    grid.append(c1, c2, c3);
    body.append(grid);
  }
  root.append(body);

  // Footer
  const footer = el("div", "footer");
  footer.append(el("span", "caption", "Pine Script® v6 · Vela by LuxAlgo"));
  if (data.chart_url) {
    const cta = el("button", "btn btn-primary", "Open on Vela Chart");
    cta.type = "button";
    cta.append(arrowIcon());
    cta.addEventListener("click", () => void openExternal(data.chart_url!));
    footer.append(cta);
  }
  root.append(footer);
}

function renderResult(result: { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean }) {
  const data = (result.structuredContent ?? {}) as CardPayload;
  const text = result.content?.find((c) => c.type === "text")?.text;

  if (data.error_code === "usage_limit_reached" || data.error_code === "insufficient_usage") {
    renderPaywall(data, text);
    return;
  }
  if (data.in_sample) {
    renderBacktest(data);
    return;
  }
  if (data.saved !== undefined || data.valid !== undefined || data.script_id !== undefined) {
    renderSavedScript(data);
    return;
  }
  if (result.isError) {
    renderError(text ?? "Could not complete request.");
    return;
  }
  renderLoading();
}

// Initial skeleton before host delivers tool input / result.
renderLoading();

app.ontoolinput = ({ arguments: args }) => {
  renderLoading(args as Record<string, unknown> | undefined);
};

app.ontoolresult = (result) => {
  renderResult(result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean });
};

app.onhostcontextchanged = (ctx: Partial<McpUiHostContext>) => {
  if (ctx.theme === "light" || ctx.theme === "dark") applyTheme(ctx.theme);
};

// Preview event hook for local visual verification in headless browsers.
window.addEventListener("vela:preview", (event) => {
  const detail = (event as CustomEvent<{ theme?: string; result?: Parameters<typeof renderResult>[0]; loading?: Record<string, unknown> }>).detail;
  if (detail?.theme) applyTheme(detail.theme);
  if (detail?.loading) renderLoading(detail.loading);
  else if (detail?.result) renderResult(detail.result);
});

// Compatibility: older ChatGPT hosts expose initial output on window.openai.toolOutput.
const legacyOutput = (window as unknown as { openai?: { toolOutput?: CardPayload } }).openai?.toolOutput;
if (legacyOutput && typeof legacyOutput === "object") {
  renderResult({ structuredContent: legacyOutput });
}

void app.connect().then(() => {
  const ctx = app.getHostContext();
  if (ctx?.theme) applyTheme(ctx.theme);
}).catch(() => {
  // Standalone preview without MCP host
});
