/*
  ui://vela/backtest-card — Native Vela terminal view for quant_backtest_script
  and quant_save_script.

  Zero external network requests. Renders a HiDPI ResizeObserver-driven Canvas
  equity curve (green above 0%, red below 0%, crisp 1:1 labels at every width,
  interactive hover crosshair + tooltip), Vela's hairline-divided KPI strip,
  lower performance/benchmark/OOS analytics drawers in side-panel/fullscreen
  mode, saved-script status view, and out-of-usage paywall view.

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
  open_profit?: number;
  cagr_pct?: number;
  max_drawdown?: number;
  max_drawdown_pct?: number;
  max_runup?: number;
  max_runup_pct?: number;
  sharpe_ratio?: number;
  sortino_ratio?: number;
  buy_and_hold_pnl?: number;
  buy_and_hold_pct?: number;
  strategy_outperformance?: number;
  closed_trades?: number;
  open_trades?: number;
  risk_halted?: boolean;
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
  error_code?: string;
  window?: string;
  resets_at?: string;
  usage_url?: string;
  upgrade_url?: string;
};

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
  { name: "LuxAlgo Vela Backtest Card", version: "1.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);

let activeCleanup: (() => void) | null = null;
let lastRenderedResult: Parameters<typeof renderResult>[0] | null = null;

function applyTheme(theme: string | undefined) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  if (lastRenderedResult) renderResult(lastRenderedResult);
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
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
  const digits = abs >= 1000 ? 0 : 2;
  return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: digits })}`;
}

function fmtCompactMoney(n: number | undefined | null, signed = true): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : signed && n > 0 ? "+" : "";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return fmtMoney(n, signed);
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

function fmtDateShort(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

function fmtDateRange(fromIso: string | undefined, toIso: string | undefined): string {
  const a = fromIso?.slice(0, 10);
  const b = toIso?.slice(0, 10);
  if (a && b) return `${a} – ${b}`;
  return a || b || "";
}

function cssVar(name: string, fallback: string): string {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

function clearView() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  root.replaceChildren();
}

function buildFooter(scriptId?: string | null): HTMLElement {
  const footer = el("footer", "footer");
  footer.append(el("span", undefined, "Historical simulation under stated assumptions, not trading advice."));
  const right = el("span", "footer-brand");
  right.append(velaMarkSvg(), document.createTextNode(scriptId ? `Vela by LuxAlgo · ${scriptId.slice(0, 10)}` : "Vela by LuxAlgo"));
  footer.append(right);
  return footer;
}

/* ── Interactive HiDPI Canvas Equity Curve ────────────────────────────────── */

type CurveMountOptions = {
  isCurveRaw: number[] | undefined;
  oosCurveRaw: number[] | undefined;
  initialCapital: number;
  startDate?: string;
  endDate?: string;
  oosStartDate?: string;
  onHover?: (info: { index: number; total: number; pct: number; equity: number; ddFromPeak: number; phase: "IS" | "OOS" } | null) => void;
};

function mountEquityCanvas(
  wrap: HTMLElement,
  tooltip: HTMLElement,
  opts: CurveMountOptions,
): { cleanup: () => void; finalPct: number; peakPct: number; troughPct: number; hasOos: boolean } | null {
  const isPoints = (opts.isCurveRaw ?? []).filter((v) => Number.isFinite(v));
  const oosRaw = (opts.oosCurveRaw ?? []).filter((v) => Number.isFinite(v));
  if (isPoints.length < 2) return null;

  const endIs = isPoints[isPoints.length - 1]!;
  const hasOos = oosRaw.length >= 2;
  const oosPoints = hasOos
    ? Math.abs(oosRaw[0]!) < 0.05
      ? oosRaw.map((v) => ((1 + endIs / 100) * (1 + v / 100) - 1) * 100)
      : oosRaw
    : [];

  const points = hasOos ? [...isPoints, ...oosPoints.slice(1)] : isPoints;
  const splitIndex = isPoints.length - 1;
  const finalPct = points[points.length - 1]!;
  const peakPct = Math.max(0, ...points);
  const troughPct = Math.min(0, ...points);

  // Running peak per point for accurate hover drawdown-from-peak readout
  const ddAt: number[] = [];
  let runPeak = 0;
  for (const v of points) {
    if (v > runPeak) runPeak = v;
    const peakEq = 1 + runPeak / 100;
    const curEq = 1 + v / 100;
    ddAt.push(peakEq > 0 ? ((curEq - peakEq) / peakEq) * 100 : 0);
  }

  const canvas = el("canvas", "curve-canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `Normalized equity curve ending at ${fmtPct(finalPct, true)}`);
  wrap.prepend(canvas);

  let hoverIdx: number | null = null;
  let lastLayout = { padL: 16, padR: 64, padT: 16, padB: 24, w: 600, h: 220 };

  const computeRange = () => {
    let minV = Math.min(0, ...points);
    let maxV = Math.max(0, ...points);
    if (maxV - minV < 0.5) {
      maxV += 1;
      minV -= 1;
    }
    const pad = (maxV - minV) * 0.12;
    return { minV: minV - pad, maxV: maxV + pad };
  };

  const draw = () => {
    const rect = wrap.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(150, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padL = 16;
    const padR = 64;
    const padT = 14;
    const padB = 24;
    const plotW = Math.max(60, w - padL - padR);
    const plotH = Math.max(60, h - padT - padB);
    lastLayout = { padL, padR, padT, padB, w, h };

    const { minV, maxV } = computeRange();
    const xOf = (i: number) => padL + (points.length <= 1 ? 0 : (i / (points.length - 1)) * plotW);
    const yOf = (v: number) => padT + ((maxV - v) / (maxV - minV)) * plotH;
    const zeroY = Math.min(padT + plotH, Math.max(padT, yOf(0)));

    const cPos = cssVar("--pos", "#22c55e");
    const cNeg = cssVar("--neg", "#ef4444");
    const cGrid = cssVar("--grid", "rgba(255,255,255,0.06)");
    const cZero = cssVar("--zero", "rgba(148,163,184,0.34)");
    const cMuted = cssVar("--muted", "#8b93a7");
    const cSubtle = cssVar("--subtle", "#5f677a");
    const cSurface2 = cssVar("--surface-2", "#161a23");
    const cFg = cssVar("--fg", "#eef1f6");
    const cOosTint = cssVar("--oos-tint", "rgba(59,130,246,0.09)");
    const cOosLine = cssVar("--oos-line", "rgba(96,165,250,0.55)");
    const cCross = cssVar("--crosshair", "rgba(238,241,246,0.28)");
    const cBg = cssVar("--bg", "#0c0e12");

    // 1. Held-out OOS shaded region
    if (hasOos) {
      const splitX = xOf(splitIndex);
      ctx.fillStyle = cOosTint;
      ctx.fillRect(splitX, padT, Math.max(0, padL + plotW - splitX), plotH);
      ctx.save();
      ctx.strokeStyle = cOosLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(Math.round(splitX) + 0.5, padT);
      ctx.lineTo(Math.round(splitX) + 0.5, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';
      ctx.fillStyle = cOosLine;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("HELD-OUT OOS", splitX + 7, padT + 5);
    }

    // 2. Horizontal gridlines & crisp 1:1 right-aligned Y-axis labels
    const tickCount = plotH >= 220 ? 5 : 3;
    const rawTicks: number[] = [0];
    for (let i = 0; i < tickCount; i++) {
      const val = maxV - ((maxV - minV) * (i + 0.5)) / tickCount;
      if (Math.abs(yOf(val) - zeroY) >= 22) rawTicks.push(val);
    }
    rawTicks.sort((a, b) => b - a);

    // Filter ticks so no two labels ever collide vertically
    const ticks: number[] = [];
    for (const tv of rawTicks) {
      const ty = yOf(tv);
      if (ticks.every((existing) => Math.abs(yOf(existing) - ty) >= 20)) {
        ticks.push(tv);
      }
    }

    const endX = xOf(points.length - 1);
    const endY = yOf(finalPct);
    const hoverY = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length ? yOf(points[hoverIdx]!) : null;
    const tagH = 18;
    const clampTagY = (rawY: number) => Math.min(padT + plotH - tagH / 2, Math.max(padT + tagH / 2, rawY));
    const endTagY = clampTagY(endY);
    const hoverTagY = hoverY !== null ? clampTagY(hoverY) : null;

    ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = "middle";
    for (const tv of ticks) {
      const y = Math.round(yOf(tv)) + 0.5;
      const isZero = Math.abs(tv) < 1e-6;
      ctx.save();
      ctx.strokeStyle = isZero ? cZero : cGrid;
      ctx.lineWidth = 1;
      if (isZero) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.restore();

      const collidesWithEnd = Math.abs(y - endTagY) < 17;
      const collidesWithHover = hoverTagY !== null && Math.abs(y - hoverTagY) < 17;
      if (!collidesWithEnd && !collidesWithHover) {
        ctx.fillStyle = isZero ? cMuted : cSubtle;
        ctx.textAlign = "right";
        ctx.fillText(fmtPct(tv, tv > 0.05), w - 10, y);
      }
    }

    // Right price-scale divider hairline
    ctx.strokeStyle = cGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(padL + plotW) + 0.5, padT);
    ctx.lineTo(Math.round(padL + plotW) + 0.5, padT + plotH);
    ctx.stroke();

    // 3. Split positive (above 0%) & negative (below 0%) area fills + strokes (Vela NetProfitChart style)
    const traceCurve = () => {
      ctx.beginPath();
      points.forEach((v, i) => {
        const x = xOf(i);
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    };

    // Positive fill clipped above zeroY
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, Math.max(0, zeroY - padT));
    ctx.clip();
    const posGrad = ctx.createLinearGradient(0, padT, 0, zeroY);
    posGrad.addColorStop(0, "rgba(34, 197, 94, 0.24)");
    posGrad.addColorStop(1, "rgba(34, 197, 94, 0.02)");
    traceCurve();
    ctx.lineTo(xOf(points.length - 1), zeroY);
    ctx.lineTo(xOf(0), zeroY);
    ctx.closePath();
    ctx.fillStyle = posGrad;
    ctx.fill();
    traceCurve();
    ctx.strokeStyle = cPos;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // Negative fill clipped below zeroY
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, zeroY, plotW, Math.max(0, padT + plotH - zeroY));
    ctx.clip();
    const negGrad = ctx.createLinearGradient(0, zeroY, 0, padT + plotH);
    negGrad.addColorStop(0, "rgba(239, 68, 68, 0.03)");
    negGrad.addColorStop(1, "rgba(239, 68, 68, 0.24)");
    traceCurve();
    ctx.lineTo(xOf(points.length - 1), zeroY);
    ctx.lineTo(xOf(0), zeroY);
    ctx.closePath();
    ctx.fillStyle = negGrad;
    ctx.fill();
    traceCurve();
    ctx.strokeStyle = cNeg;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // 4. Right-axis active final-value tag (Vela price-scale style)
    const endColor = finalPct >= 0 ? cPos : cNeg;
    const tagText = fmtPct(finalPct, true);
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const tagW = Math.max(50, ctx.measureText(tagText).width + 12);
    const tagX = padL + plotW + 4;
    const tagY = endTagY;

    ctx.fillStyle = endColor;
    ctx.beginPath();
    ctx.roundRect(tagX, tagY - tagH / 2, Math.min(tagW, w - tagX - 4), tagH, 4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, tagX + Math.min(tagW, w - tagX - 4) / 2, tagY);

    // Terminal marker dot
    ctx.beginPath();
    ctx.arc(endX, endY, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = endColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = cBg;
    ctx.stroke();

    // 5. Bottom X-axis date anchors
    const axisY = padT + plotH + 14;
    ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';
    ctx.fillStyle = cSubtle;
    ctx.textBaseline = "middle";
    if (opts.startDate) {
      ctx.textAlign = "left";
      ctx.fillText(fmtDateShort(opts.startDate), padL, axisY);
    }
    if (hasOos && opts.oosStartDate) {
      ctx.textAlign = "center";
      ctx.fillText(fmtDateShort(opts.oosStartDate), xOf(splitIndex), axisY);
    }
    if (opts.endDate) {
      ctx.textAlign = "right";
      ctx.fillText(fmtDateShort(opts.endDate), padL + plotW, axisY);
    }

    // 6. Interactive crosshair overlay when hovering
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length) {
      const hv = points[hoverIdx]!;
      const hx = xOf(hoverIdx);
      const hy = yOf(hv);
      const hColor = hv >= 0 ? cPos : cNeg;

      ctx.save();
      ctx.strokeStyle = cCross;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(hx) + 0.5, padT);
      ctx.lineTo(Math.round(hx) + 0.5, padT + plotH);
      ctx.moveTo(padL, Math.round(hy) + 0.5);
      ctx.lineTo(padL + plotW, Math.round(hy) + 0.5);
      ctx.stroke();
      ctx.restore();

      // Highlighted cursor Y-axis pill
      const hTag = fmtPct(hv, true);
      const hTagY = Math.min(padT + plotH - tagH / 2, Math.max(padT + tagH / 2, hy));
      ctx.fillStyle = cSurface2;
      ctx.strokeStyle = cCross;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(tagX, hTagY - tagH / 2, Math.min(tagW, w - tagX - 4), tagH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = cFg;
      ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hTag, tagX + Math.min(tagW, w - tagX - 4) / 2, hTagY);

      // Glowing snapped ring dot
      ctx.beginPath();
      ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      ctx.fillStyle = hv >= 0 ? "rgba(34, 197, 94, 0.22)" : "rgba(239, 68, 68, 0.22)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy, 4, 0, Math.PI * 2);
      ctx.fillStyle = hColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = cBg;
      ctx.stroke();
    }
  };

  const updateTooltip = (clientX: number) => {
    const rect = wrap.getBoundingClientRect();
    const relX = clientX - rect.left;
    const plotW = Math.max(1, lastLayout.w - lastLayout.padL - lastLayout.padR);
    const ratio = Math.min(1, Math.max(0, (relX - lastLayout.padL) / plotW));
    const idx = Math.round(ratio * (points.length - 1));
    hoverIdx = idx;
    draw();

    const pct = points[idx]!;
    const equity = opts.initialCapital * (1 + pct / 100);
    const ddFromPeak = ddAt[idx] ?? 0;
    const phase: "IS" | "OOS" = hasOos && idx > splitIndex ? "OOS" : "IS";

    tooltip.replaceChildren();
    const head = el("div", "tip-head");
    head.append(
      el("span", undefined, idx === 0 ? "Start" : idx === points.length - 1 ? "Final" : `Point ${idx}/${points.length - 1}`),
      el("span", undefined, phase === "OOS" ? "Held-Out OOS" : "In-Sample"),
    );
    const main = el("div", `tip-main ${pct >= 0 ? "tone-pos" : "tone-neg"}`, fmtPct(pct, true, 2));
    const sub = el(
      "div",
      "tip-sub",
      `Equity ${fmtMoney(equity, false)}${ddFromPeak < -0.05 ? ` · DD ${fmtPct(ddFromPeak, false, 1)}` : ""}`,
    );
    tooltip.append(head, main, sub);
    tooltip.hidden = false;

    const tipX = lastLayout.padL + ratio * plotW;
    const placeLeft = tipX > lastLayout.w - 210;
    tooltip.style.left = placeLeft ? `${Math.max(12, tipX - 168)}px` : `${Math.min(lastLayout.w - 170, tipX + 14)}px`;

    opts.onHover?.({ index: idx, total: points.length - 1, pct, equity, ddFromPeak, phase });
  };

  const onMove = (ev: PointerEvent) => updateTooltip(ev.clientX);
  const onLeave = () => {
    hoverIdx = null;
    tooltip.hidden = true;
    draw();
    opts.onHover?.(null);
  };

  wrap.addEventListener("pointermove", onMove);
  wrap.addEventListener("pointerdown", onMove);
  wrap.addEventListener("pointerleave", onLeave);

  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);
  requestAnimationFrame(draw);

  return {
    cleanup: () => {
      ro.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerdown", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
    },
    finalPct,
    peakPct,
    troughPct,
    hasOos,
  };
}

/* ── View Renderers ───────────────────────────────────────────────────────── */

function renderLoading(args?: Record<string, unknown>) {
  clearView();
  const sym = typeof args?.symbol === "string" ? args.symbol.toUpperCase() : "";
  const tf = args?.timeframe !== undefined ? formatTimeframeShort(args.timeframe as number | string) : "";
  const label = [sym, tf].filter(Boolean).join(" · ");

  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  const line = el("div", "title-line");
  line.append(el("h1", "title", label ? `Backtesting ${label}` : "Running Vela Backtest"));
  if (label) line.append(el("span", "ticker-tag", label));
  block.append(line, el("span", "subline", "Running Pine Script® in isolated LuxAlgo sandbox"));
  left.append(block);
  topbar.append(left, el("span", "status-pill", "Running"));
  root.append(topbar);

  const strip = el("div", "kpi-strip");
  for (let i = 0; i < 6; i++) {
    const cell = el("div", "kpi-cell");
    const s1 = el("div", "skel");
    s1.style.height = "10px";
    s1.style.width = "54%";
    const s2 = el("div", "skel");
    s2.style.height = "20px";
    s2.style.width = "72%";
    s2.style.marginTop = "4px";
    cell.append(s1, s2);
    strip.append(cell);
  }
  root.append(strip);

  const stage = el("div", "chart-stage");
  stage.style.padding = "16px";
  const chartSkel = el("div", "skel");
  chartSkel.style.flex = "1";
  chartSkel.style.minHeight = "180px";
  stage.append(chartSkel);
  root.append(stage, buildFooter());
}

function renderPaywall(data: CardPayload, fallbackText?: string) {
  clearView();
  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(
    el("h1", "title", data.error_code === "usage_limit_reached" ? "Quant Usage Limit Reached" : "Out of Quant Usage"),
    el("span", "subline", "Vela by LuxAlgo"),
  );
  left.append(block);
  topbar.append(left, el("span", "status-pill warn", "Usage Limit"));
  root.append(topbar);

  const body = el("div", "content-body");
  const box = el("div", "paywall-box");
  const head = el("div", "paywall-head");
  head.append(
    el(
      "h2",
      "paywall-title",
      data.error_code === "usage_limit_reached"
        ? `You reached your ${data.window === "session" ? "session" : "weekly"} Quant usage limit`
        : "Your Quant usage balance is depleted",
    ),
  );
  const desc = el(
    "p",
    "paywall-desc",
    fallbackText ||
      "Add extra usage or turn on auto-reload to keep backtesting, saving scripts, and controlling Vela without interruption, or upgrade your plan for higher limits.",
  );

  const actions = el("div", "actions");
  const extraBtn = el("button", "btn btn-primary", "Add Extra Usage");
  extraBtn.type = "button";
  extraBtn.append(externalIcon());
  extraBtn.addEventListener("click", () => void openExternal(data.usage_url || USAGE_URL));

  const upgradeBtn = el("button", "btn", "Upgrade Plan");
  upgradeBtn.type = "button";
  upgradeBtn.addEventListener("click", () => void openExternal(data.upgrade_url || UPGRADE_URL));

  actions.append(extraBtn, upgradeBtn);
  box.append(head, desc, actions);
  body.append(box);
  root.append(body, buildFooter());
}

function renderError(message: string) {
  clearView();
  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  block.append(el("h1", "title", "Vela Backtest"), el("span", "subline", "Request did not complete"));
  left.append(block);
  topbar.append(left, el("span", "status-pill neg", "Error"));
  root.append(topbar);

  const body = el("div", "content-body");
  const box = el("div", "paywall-box");
  box.style.borderColor = "var(--neg-border)";
  box.append(el("h2", "paywall-title", "Could not complete backtest"), el("p", "paywall-desc", message));
  body.append(box);
  root.append(body, buildFooter());
}

function renderBacktest(data: CardPayload) {
  clearView();

  const isWin = data.in_sample;
  const oosWin = data.out_of_sample ?? null;
  const isBt = isWin?.backtest ?? {};
  const isMetrics = isWin?.metrics ?? {};
  const oosBt = oosWin?.backtest ?? null;
  const oosMetrics = oosWin?.metrics ?? null;
  const market = data.market ?? {};

  const initCap = typeof isBt.initial_capital === "number" && isBt.initial_capital > 0 ? isBt.initial_capital : 100_000;
  const netProfit = isBt.net_profit;
  const finalEquity = typeof netProfit === "number" ? initCap + netProfit : null;
  const isReturnPct = typeof netProfit === "number" ? (netProfit / initCap) * 100 : null;
  const ticker = market.resolved_ticker || market.symbol || data.symbol || "Strategy";
  const tfLabel = formatTimeframeShort(market.timeframe ?? data.timeframe);
  const sourceLabel = market.source ? market.source.toUpperCase() : "";
  const marketPillText = [ticker, tfLabel, sourceLabel].filter(Boolean).join(" · ");
  const titleText = data.script_name || data.name || `${ticker} Strategy`;

  const rangeStart = isBt.from;
  const rangeEnd = oosBt?.to || isBt.to;
  const totalBars = (isBt.bars ?? 0) + (oosBt?.bars ?? 0);
  const subParts = [
    fmtDateRange(rangeStart, rangeEnd),
    totalBars > 0 ? `${fmtInt(totalBars)} bars` : "",
    market.session ? `${market.session} hours` : "",
  ].filter(Boolean);

  // 1. Terminal Top Bar
  const topbar = el("header", "topbar");
  const topLeft = el("div", "topbar-left");
  topLeft.append(velaMark());

  const titleBlock = el("div", "title-block");
  const titleLine = el("div", "title-line");
  const h1 = el("h1", "title", titleText);
  h1.title = titleText;
  titleLine.append(h1);
  if (marketPillText) titleLine.append(el("span", "ticker-tag", marketPillText));
  titleBlock.append(titleLine);
  if (subParts.length > 0) titleBlock.append(el("span", "subline", subParts.join(" · ")));
  topLeft.append(titleBlock);

  const topRight = el("div", "topbar-right");
  if (data.on_chart === "added" || data.on_chart === "updated") {
    const live = el("span", "status-pill pos");
    live.append(el("span", "live-dot"), document.createTextNode("Live on Chart"));
    topRight.append(live);
  } else if (data.on_chart === "queued") {
    topRight.append(el("span", "status-pill warn", "Queued for Chart"));
  } else if (data.saved || data.script_id) {
    topRight.append(el("span", "status-pill", "Saved to Vela"));
  }
  if (data.chart_url) {
    const cta = el("button", "btn btn-primary", "Open on Vela Chart");
    cta.type = "button";
    cta.append(externalIcon());
    cta.addEventListener("click", () => void openExternal(data.chart_url!));
    topRight.append(cta);
  }
  topbar.append(topLeft, topRight);
  root.append(topbar);

  // 2. Vela Metric Strip (strictly Net Profit + Profit Factor tinted, matching Vela's BacktestSummaryStrip)
  const pf = isMetrics.profit_factor;
  const winRate = isMetrics.win_rate_pct;
  const maxDdPct = isBt.max_drawdown_pct ?? isMetrics.max_drawdown_pct;
  const closedTrades = isBt.closed_trades ?? isMetrics.closed_trades;
  const sharpe = isBt.sharpe_ratio;
  const bhPct = isBt.buy_and_hold_pct;
  const outperf = isBt.strategy_outperformance;

  const stripItems: Array<{ label: string; value: string; sub: string; tone?: "tone-pos" | "tone-neg" }> = [
    {
      label: "Net Profit",
      value: fmtMoney(netProfit, true),
      sub: isReturnPct !== null ? `${fmtPct(isReturnPct, true, 2)} return` : `Cap ${fmtMoney(initCap, false)}`,
      tone: typeof netProfit === "number" ? (netProfit > 0 ? "tone-pos" : netProfit < 0 ? "tone-neg" : undefined) : undefined,
    },
    {
      label: "Profit Factor",
      value: pf !== null && pf !== undefined ? fmtNum(pf, 2) : "—",
      sub: typeof isBt.cagr_pct === "number" ? `CAGR ${fmtPct(isBt.cagr_pct, true)}` : "Gross P / L",
      tone: typeof pf === "number" ? (pf > 1 ? "tone-pos" : pf < 1 ? "tone-neg" : undefined) : undefined,
    },
    {
      label: "Win Rate",
      value: winRate !== null && winRate !== undefined ? fmtPct(winRate, false) : "—",
      sub: `${fmtInt(closedTrades)} trades`,
    },
    {
      label: "Max Drawdown",
      value: typeof maxDdPct === "number" ? fmtPct(-Math.abs(maxDdPct), false) : "—",
      sub: typeof isBt.max_drawdown === "number" ? `-${fmtMoney(Math.abs(isBt.max_drawdown), false)}` : "Peak to trough",
    },
    {
      label: "Sharpe Ratio",
      value: sharpe !== null && sharpe !== undefined ? fmtNum(sharpe, 2) : "—",
      sub: typeof isBt.sortino_ratio === "number" ? `Sortino ${fmtNum(isBt.sortino_ratio, 2)}` : "Risk-adjusted",
    },
    {
      label: "Buy & Hold",
      value: bhPct !== undefined && bhPct !== null ? fmtPct(bhPct, true) : "—",
      sub: typeof outperf === "number" ? `Alpha ${fmtCompactMoney(outperf, true)}` : "Window benchmark",
    },
  ];

  const kpiStrip = el("section", "kpi-strip");
  for (const item of stripItems) {
    const cell = el("div", "kpi-cell");
    cell.append(
      el("span", "kpi-label", item.label),
      el("span", `kpi-val${item.tone ? ` ${item.tone}` : ""}`, item.value),
      el("span", "kpi-sub", item.sub),
    );
    kpiStrip.append(cell);
  }
  root.append(kpiStrip);

  // 3. Hero Interactive HiDPI Equity Curve Stage
  const stage = el("section", "chart-stage");
  const toolbar = el("div", "chart-toolbar");
  const tbLeft = el("div", "chart-toolbar-left");
  tbLeft.append(el("span", "chart-heading", "Normalized Equity (%)"));

  const readoutEl = el("span", "chart-readout");
  const setIdleReadout = (peak?: number) => {
    readoutEl.replaceChildren();
    const parts: string[] = [];
    if (finalEquity !== null) parts.push(`Equity ${fmtMoney(finalEquity, false)}`);
    if (peak !== undefined && Number.isFinite(peak)) parts.push(`Peak ${fmtPct(peak, true)}`);
    if (typeof isBt.max_runup_pct === "number") parts.push(`Runup ${fmtPct(isBt.max_runup_pct, true)}`);
    readoutEl.textContent = parts.join(" · ");
  };
  tbLeft.append(readoutEl);

  const tbRight = el("div", "chart-toolbar-right");
  const isLeg = el("span", "legend-item");
  const swPos = el("span", "legend-dot");
  swPos.style.background = "var(--pos)";
  isLeg.append(swPos, document.createTextNode("Above 0%"));
  const negLeg = el("span", "legend-item");
  const swNeg = el("span", "legend-dot");
  swNeg.style.background = "var(--neg)";
  negLeg.append(swNeg, document.createTextNode("Below 0%"));
  tbRight.append(isLeg, negLeg);

  if (oosWin?.equity_curve_pct && oosWin.equity_curve_pct.length >= 2) {
    const oosLeg = el("span", "legend-item");
    const swOos = el("span", "legend-dot");
    swOos.style.background = "var(--oos-line)";
    oosLeg.append(swOos, document.createTextNode("Held-Out OOS"));
    tbRight.append(oosLeg);
  }
  toolbar.append(tbLeft, tbRight);

  const canvasWrap = el("div", "canvas-wrap");
  const tooltip = el("div", "hover-tip");
  tooltip.hidden = true;
  canvasWrap.append(tooltip);

  stage.append(toolbar, canvasWrap);
  root.append(stage);

  const mounted = mountEquityCanvas(canvasWrap, tooltip, {
    isCurveRaw: isWin?.equity_curve_pct,
    oosCurveRaw: oosWin?.equity_curve_pct,
    initialCapital: initCap,
    startDate: rangeStart,
    endDate: rangeEnd,
    oosStartDate: oosBt?.from,
    onHover: (info) => {
      if (!info) {
        setIdleReadout(mounted?.peakPct);
        return;
      }
      readoutEl.replaceChildren();
      const valStrong = el("strong", info.pct >= 0 ? "tone-pos" : "tone-neg", fmtPct(info.pct, true, 2));
      readoutEl.append(
        valStrong,
        document.createTextNode(` · ${fmtMoney(info.equity, false)}`),
        ...(info.ddFromPeak < -0.05 ? [document.createTextNode(` · DD ${fmtPct(info.ddFromPeak, false, 1)}`)] : []),
        ...(oosWin ? [document.createTextNode(` · ${info.phase === "OOS" ? "Held-Out OOS" : "In-Sample"}`)] : []),
      );
    },
  });
  if (mounted) {
    activeCleanup = mounted.cleanup;
    setIdleReadout(mounted.peakPct);
  } else {
    setIdleReadout();
    canvasWrap.style.display = "grid";
    canvasWrap.style.placeItems = "center";
    canvasWrap.append(el("span", "subline", "No closed-trade equity curve points in this window."));
  }

  // 4. Lower Institutional Breakdown Panels (fills side-panel/fullscreen cleanly)
  const details = el("section", "details-grid");

  // Left Pane: Profit & Risk Profile
  const leftPane = el("div", "detail-pane");
  const leftHead = el("div", "pane-head");
  leftHead.append(
    el("span", "pane-title", "Profit & Risk Profile"),
    el("span", "pane-meta", `Start ${fmtMoney(initCap, false)}`),
  );
  leftPane.append(leftHead);

  const gp = typeof isBt.gross_profit === "number" ? Math.abs(isBt.gross_profit) : null;
  const gl = typeof isBt.gross_loss === "number" ? Math.abs(isBt.gross_loss) : null;
  if (gp !== null && gl !== null && gp + gl > 0) {
    const gpPct = Math.max(4, Math.min(96, (gp / (gp + gl)) * 100));
    const barBlock = el("div", "bar-block");
    const labels = el("div", "bar-labels");
    labels.append(
      el("span", "tone-pos", `Gross Profit ${fmtMoney(gp, true)}`),
      el("span", "tone-neg", `Gross Loss -${fmtMoney(gl, false)}`),
    );
    const track = el("div", "bar-track");
    const posBar = el("div", "bar-fill-pos");
    posBar.style.width = `${gpPct.toFixed(1)}%`;
    const negBar = el("div", "bar-fill-neg");
    negBar.style.width = `${(100 - gpPct).toFixed(1)}%`;
    track.append(posBar, negBar);
    barBlock.append(labels, track);
    leftPane.append(barBlock);
  }

  const leftSpecs = el("div", "spec-grid");
  const addSpec = (container: HTMLElement, k: string, v: string, cls?: string) => {
    const row = el("div", "spec-row");
    row.append(el("span", "spec-k", k), el("span", `spec-v${cls ? ` ${cls}` : ""}`, v));
    container.append(row);
  };
  addSpec(leftSpecs, "Final Equity", fmtMoney(finalEquity, false));
  addSpec(leftSpecs, "Max Runup", typeof isBt.max_runup_pct === "number" ? fmtPct(isBt.max_runup_pct, true) : "—");
  addSpec(leftSpecs, "Open Trades", fmtInt(isBt.open_trades ?? 0));
  addSpec(leftSpecs, "Open P&L", fmtMoney(isBt.open_profit ?? 0, true));
  leftPane.append(leftSpecs);
  details.append(leftPane);

  // Right Pane: Held-Out OOS (if present) OR Benchmark & Integrity
  const rightPane = el("div", "detail-pane");
  if (oosWin && oosBt) {
    const oosHead = el("div", "pane-head");
    oosHead.append(
      el("span", "pane-title", "Held-Out Out-of-Sample"),
      el("span", "pane-meta", `${fmtDateRange(oosBt.from, oosBt.to)} · ${fmtInt(oosBt.closed_trades)} trades`),
    );
    rightPane.append(oosHead);

    const oosGrid = el("div", "oos-grid");
    const oosPf = oosMetrics?.profit_factor;
    const oosDd = oosBt.max_drawdown_pct ?? oosMetrics?.max_drawdown_pct;
    const oosItems: Array<{ k: string; v: string; cls?: string }> = [
      {
        k: "OOS Net Profit",
        v: fmtMoney(oosBt.net_profit, true),
        cls: typeof oosBt.net_profit === "number" ? (oosBt.net_profit > 0 ? "tone-pos" : oosBt.net_profit < 0 ? "tone-neg" : undefined) : undefined,
      },
      {
        k: "OOS Profit Factor",
        v: oosPf !== null && oosPf !== undefined ? fmtNum(oosPf, 2) : "—",
        cls: typeof oosPf === "number" ? (oosPf > 1 ? "tone-pos" : oosPf < 1 ? "tone-neg" : undefined) : undefined,
      },
      {
        k: "OOS Max DD",
        v: typeof oosDd === "number" ? fmtPct(-Math.abs(oosDd), false) : "—",
      },
      {
        k: "OOS Buy & Hold",
        v: fmtPct(oosBt.buy_and_hold_pct, true),
      },
    ];
    for (const m of oosItems) {
      const cell = el("div", "oos-cell");
      cell.append(el("span", "oos-k", m.k), el("span", `oos-v${m.cls ? ` ${m.cls}` : ""}`, m.v));
      oosGrid.append(cell);
    }
    rightPane.append(oosGrid);
  } else {
    const benchHead = el("div", "pane-head");
    benchHead.append(
      el("span", "pane-title", "Benchmark & Integrity"),
      el("span", "pane-meta", isBt.risk_halted ? "Risk halted" : "Clean run"),
    );
    rightPane.append(benchHead);

    if (isReturnPct !== null && typeof bhPct === "number") {
      const scale = Math.max(Math.abs(isReturnPct), Math.abs(bhPct), 1);
      const barBlock = el("div", "bar-block");
      const labels = el("div", "bar-labels");
      labels.append(
        el("span", isReturnPct >= 0 ? "tone-pos" : "tone-neg", `Strategy ${fmtPct(isReturnPct, true)}`),
        el("span", undefined, `Buy & Hold ${fmtPct(bhPct, true)}`),
      );
      const track = el("div", "bar-track");
      const stratFill = el("div", isReturnPct >= 0 ? "bar-fill-pos" : "bar-fill-neg");
      stratFill.style.width = `${Math.max(3, (Math.abs(isReturnPct) / scale) * 100).toFixed(1)}%`;
      track.append(stratFill);
      const track2 = el("div", "bar-track");
      const bhFill = el("div", "bar-fill-muted");
      bhFill.style.width = `${Math.max(3, (Math.abs(bhPct) / scale) * 100).toFixed(1)}%`;
      track2.append(bhFill);
      barBlock.append(labels, track, track2);
      rightPane.append(barBlock);
    }

    const rightSpecs = el("div", "spec-grid");
    addSpec(
      rightSpecs,
      "Outperformance",
      fmtCompactMoney(outperf, true),
      typeof outperf === "number" ? (outperf > 0 ? "tone-pos" : outperf < 0 ? "tone-neg" : undefined) : undefined,
    );
    addSpec(
      rightSpecs,
      "Integrity",
      data.integrity_warnings?.length ? `${data.integrity_warnings.length} warning(s)` : "No lookahead flags",
      data.integrity_warnings?.length ? "tone-warn" : undefined,
    );
    rightPane.append(rightSpecs);
  }
  details.append(rightPane);
  root.append(details);

  // 5. Optional Warning / Plan Cap Notice
  if ((data.integrity_warnings && data.integrity_warnings.length > 0) || market.history_limited) {
    const notice = el("div", "notice-bar");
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

  root.append(buildFooter(data.script_id));
}

function renderSavedScript(data: CardPayload) {
  clearView();
  const name = data.name || data.script_name || data.script?.title || "Pine Script®";
  const rawType = data.type || data.script?.type || "script";
  const typeLabel = rawType.charAt(0).toUpperCase() + rawType.slice(1);
  const pineVer = data.script?.pine_version ?? 6;
  const valid = data.valid === true;
  const saved = data.saved === true;

  const topbar = el("header", "topbar");
  const left = el("div", "topbar-left");
  left.append(velaMark());
  const block = el("div", "title-block");
  const line = el("div", "title-line");
  const h1 = el("h1", "title", name);
  h1.title = name;
  line.append(h1, el("span", "ticker-tag", typeLabel));
  block.append(
    line,
    el(
      "span",
      "subline",
      saved ? "Saved to Indicators / My Scripts in your Vela account" : "Lint check did not pass — nothing was saved",
    ),
  );
  left.append(block);

  const right = el("div", "topbar-right");
  right.append(el("span", `status-pill ${valid ? "pos" : "neg"}`, valid ? `Pine v${pineVer} Valid` : "Lint Failed"));
  if (data.on_chart === "added" || data.on_chart === "updated") {
    const live = el("span", "status-pill pos");
    live.append(el("span", "live-dot"), document.createTextNode("Live on Chart"));
    right.append(live);
  } else if (data.on_chart === "queued") {
    right.append(el("span", "status-pill warn", "Queued for Chart"));
  }
  if (data.chart_url) {
    const cta = el("button", "btn btn-primary", "Open on Vela Chart");
    cta.type = "button";
    cta.append(externalIcon());
    cta.addEventListener("click", () => void openExternal(data.chart_url!));
    right.append(cta);
  }
  topbar.append(left, right);
  root.append(topbar);

  const body = el("div", "content-body");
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
    const strip = el("div", "meta-strip");
    const c1 = el("div", "meta-cell");
    c1.append(el("span", "kpi-label", "Script Type"), el("span", "oos-v", `${typeLabel}${data.script?.overlay ? " · Overlay" : ""}`));
    const c2 = el("div", "meta-cell");
    c2.append(el("span", "kpi-label", "Script ID"), el("span", "oos-v mono", data.script_id ?? "—"));
    const c3 = el("div", "meta-cell");
    const target = [data.symbol?.toUpperCase(), formatTimeframeShort(data.timeframe)].filter(Boolean).join(" · ");
    c3.append(el("span", "kpi-label", target ? "Chart Target" : "Destination"), el("span", "oos-v", target || "My Scripts"));
    strip.append(c1, c2, c3);
    body.append(strip);
  }
  root.append(body, buildFooter(data.script_id));
}

function renderResult(result: { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean }) {
  lastRenderedResult = result;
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

renderLoading();

app.ontoolinput = ({ arguments: args }) => {
  renderLoading(args as Record<string, unknown> | undefined);
};

app.ontoolresult = (result) => {
  renderResult(result as { structuredContent?: unknown; content?: Array<{ type?: string; text?: string }>; isError?: boolean });
};

app.onhostcontextchanged = (ctx: Partial<McpUiHostContext>) => {
  if (ctx.theme === "light" || ctx.theme === "dark") applyTheme(ctx.theme);
  if (ctx.displayMode) applyDisplayMode(ctx.displayMode);
};

window.addEventListener("vela:preview", (event) => {
  const detail = (
    event as CustomEvent<{
      theme?: string;
      displayMode?: string;
      result?: Parameters<typeof renderResult>[0];
      loading?: Record<string, unknown>;
    }>
  ).detail;
  if (detail?.theme) document.documentElement.dataset.theme = detail.theme === "light" ? "light" : "dark";
  if (detail?.displayMode) applyDisplayMode(detail.displayMode);
  if (detail?.loading) renderLoading(detail.loading);
  else if (detail?.result) renderResult(detail.result);
});

const legacyOutput = (window as unknown as { openai?: { toolOutput?: CardPayload } }).openai?.toolOutput;
if (legacyOutput && typeof legacyOutput === "object") {
  renderResult({ structuredContent: legacyOutput });
}

void app
  .connect()
  .then(() => {
    const ctx = app.getHostContext();
    if (ctx?.theme) applyTheme(ctx.theme);
    if (ctx?.displayMode) applyDisplayMode(ctx.displayMode);
  })
  .catch(() => {
    // Standalone preview without MCP host
  });
