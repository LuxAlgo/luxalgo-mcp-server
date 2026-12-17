// The API samples closed-trade P&L in trade order. The two windows each
// start with their own capital. Samples have neither bar times nor trade IDs.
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
  max_runup_pct?: number;
  sharpe_ratio?: number;
  sortino_ratio?: number;
  buy_and_hold_pct?: number;
  strategy_outperformance?: number;
  closed_trades?: number;
  open_trades?: number;
  risk_halted?: boolean;
};

export type BacktestWindow = {
  metrics?: Record<string, number | null>;
  backtest?: BacktestStats;
  equity_curve_pct?: number[];
};

export type Maybe = number | undefined | null;
export const finite = (value: Maybe): value is number => typeof value === "number" && Number.isFinite(value);
export const negative = (value: Maybe) => finite(value) ? -Math.abs(value) : null;
export function windowData(win: BacktestWindow, label: string) {
  const b = win.backtest ?? {};
  const m = win.metrics ?? {};
  const net = b.net_profit ?? m.net_profit_ccy;
  const capital = b.initial_capital;
  const returns = m.net_profit_pct ?? (finite(net) && finite(capital) && capital > 0 ? net / capital * 100 : null);
  const trades = b.closed_trades ?? m.closed_trades;
  const loss = negative(b.gross_loss ?? m.gross_loss_ccy);
  const gross = b.gross_profit ?? m.gross_profit_ccy;
  const raw = win.equity_curve_pct;
  const curve = trades !== 0 && Array.isArray(raw) && raw.length >= 2 && raw.every(finite) ? raw : [];
  // Quant uses 999 for a profitable window with no losing trades.
  const noLosses = m.profit_factor === 999 && (loss === 0 || m.losing_trades === 0);
  return {
    b, m, net, capital, returns, trades, loss, gross, curve, noLosses, label,
    dates: [b.from, b.to].filter((d): d is string => typeof d === "string").map(d => d.slice(0, 10)).join(" – "),
    winRate: trades === 0 ? null : m.win_rate_pct,
    cagr: b.cagr_pct ?? m.cagr_pct,
    maxDrawdown: negative(b.max_drawdown_pct ?? m.max_drawdown_pct),
    sharpe: b.sharpe_ratio ?? m.sharpe_ratio,
    sortino: b.sortino_ratio ?? m.sortino_ratio,
  };
}
export type Results = ReturnType<typeof windowData>;

type Point = { x: number; y: number };

export function sampledDrawdown(returns: number[]): number[] {
  let peak = 0;
  return returns.map(value => {
    peak = Math.max(peak, value);
    return ((value - peak) / (100 + peak)) * 100;
  });
}

// Slope-limited cubic Hermite segments, as in the Verified Library.
// Keep every turning point without adding apparent wins or losses.
export function seriesPath(points: Point[]): string {
  const slopes = points.map(({ y }, index) => {
    const prev = points[index - 1];
    const next = points[index + 1];
    if (!prev) return next ? next.y - y : 0;
    if (!next) return y - prev.y;
    const a = y - prev.y;
    const b = next.y - y;
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  const xy = (x: number, y: number) => x.toFixed(2) + " " + y.toFixed(2);
  return points.map(({ x, y }, i) => {
    const prev = points[i - 1];
    if (!prev) return "M" + xy(x, y);
    const step = (x - prev.x) / 3;
    return "C" + xy(prev.x + step, prev.y + slopes[i - 1]! / 3) +
      " " + xy(x - step, y - slopes[i]! / 3) + " " + xy(x, y);
  }).join(" ");
}

export function coordinates(values: number[], width: number, height: number, pad: number) {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const project = (value: number) => max === min ? height / 2 :
    pad + ((max - value) / (max - min)) * (height - 2 * pad);
  const points = values.map((v, i) => ({
    x: pad + i / (values.length - 1) * (width - pad * 2),
    y: project(v),
  }));
  return { points, project, min, max };
}

// A common, signed scale. A losing strategy must extend left of zero,
// including when its benchmark is a gain.
export function barScale(a: number, b: number) {
  const lower = Math.min(0, a, b);
  const span = Math.max(0, a, b) - lower || 1;
  const zero = -100 * lower / span;
  return (value: number) => ({
    zero, start: zero + 100 * Math.min(0, value) / span, width: Math.abs(100 * value / span),
  });
}
