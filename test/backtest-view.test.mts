// Run with Node 22.18+ using node --test test/backtest-view.test.mts.
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { barScale, sampledDrawdown, windowData } from "../view/backtest-card/series.ts";

test("each simulation shows the return on its own starting balance", () => {
  const first = windowData({
    backtest: { net_profit: 200, initial_capital: 100 },
    equity_curve_pct: [0, 200],
  }, "In-sample");
  const heldOut = windowData({
    backtest: { net_profit: 25, initial_capital: 500 },
    equity_curve_pct: [0, -2, 5],
  }, "Out-of-sample");
  assert.equal(first.returns, 200);
  assert.equal(heldOut.returns, 5);
  assert.deepEqual(heldOut.curve, [0, -2, 5]);
});

test("a missing capital amount cannot invent a percentage, and zero trades cannot invent a curve", () => {
  const result = windowData({
    backtest: { net_profit: 0, closed_trades: 0 },
    equity_curve_pct: [0, 0],
  }, "Full period");
  assert.equal(result.returns, null);
  assert.equal(result.winRate, null);
  assert.deepEqual(result.curve, []);
});

test("sampled drawdown is relative to peak equity and leaves the engine's exact drawdown intact", () => {
  const win = windowData({
    backtest: { max_drawdown_pct: 40 },
    equity_curve_pct: [0, -10, 100, 50, 120],
  }, "Full period");
  assert.deepEqual(sampledDrawdown(win.curve), [0, -10, 0, -25, 0]);
  assert.equal(win.maxDrawdown, -40);
});

test("a strategy with no losses is distinguished from an actual 999 profit factor", () => {
  const metrics = { profit_factor: 999 };
  assert.equal(windowData({ metrics, backtest: { gross_loss: 0 } }, "Full period").noLosses, true);
  assert.equal(windowData({ metrics, backtest: { gross_loss: 1 } }, "Full period").noLosses, false);
});

test("benchmark losses and gains occupy opposite sides of the same zero axis", () => {
  const scale = barScale(-5, 15);
  assert.deepEqual(scale(-5), { zero: 25, start: 0, width: 25 });
  assert.deepEqual(scale(15), { zero: 25, start: 25, width: 75 });
  assert.equal(barScale(0, 0)(0).width, 0);
});
