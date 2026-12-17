/*
  Self-contained MCP App views for Quant backtests, saved Pine Script® cards,
  and autonomous Backtest Loop progress monitors (SEP-1865 / ext-apps).

  Built by `npm run build:chart` (scripts/build-chart-view.mjs) into:
    dist/chart/vela-backtest-card.html   -> ui://vela/backtest-card
    dist/chart/vela-backtest-loop.html   -> ui://vela/backtest-loop

  Zero external network requests: all CSS, SVG and JS are bundled inline.
  Literal `new URL(..., import.meta.url)` paths match tools/chart/tools.ts so
  Vercel's file tracing bundles both HTML files automatically.
*/
import { readFileSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/server";
import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import { CHART_ORIGIN } from "../_shared/vela.js";

export const BACKTEST_CARD_URI = "ui://vela/backtest-card";
export const BACKTEST_LOOP_URI = "ui://vela/backtest-loop";

const OPEN_LINK_DOMAINS = [
  ...new Set(["https://vela.luxalgo.com", "https://app.luxalgo.com", new URL(CHART_ORIGIN).origin]),
];

const BACKTEST_CARD_CANDIDATES = [
  new URL("../../chart/vela-backtest-card.html", import.meta.url),
  new URL("../../../dist/chart/vela-backtest-card.html", import.meta.url),
];

const BACKTEST_LOOP_CANDIDATES = [
  new URL("../../chart/vela-backtest-loop.html", import.meta.url),
  new URL("../../../dist/chart/vela-backtest-loop.html", import.meta.url),
];

let cachedCardHtml: string | undefined;
let cachedLoopHtml: string | undefined;

function readBuiltView(candidates: readonly URL[], fallbackTitle: string): string | undefined {
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, "utf8");
    } catch {
      // try the next layout
    }
  }
  return undefined;
}

function backtestCardHtml(): string {
  if (cachedCardHtml !== undefined) return cachedCardHtml;
  const loaded = readBuiltView(BACKTEST_CARD_CANDIDATES, "Vela backtest card");
  if (loaded !== undefined) {
    cachedCardHtml = loaded;
    return loaded;
  }
  return "<!doctype html><meta charset=utf-8><p>The Vela backtest card view is not built. Run <code>npm run build:chart</code>.</p>";
}

function backtestLoopHtml(): string {
  if (cachedLoopHtml !== undefined) return cachedLoopHtml;
  const loaded = readBuiltView(BACKTEST_LOOP_CANDIDATES, "Vela backtest loop");
  if (loaded !== undefined) {
    cachedLoopHtml = loaded;
    return loaded;
  }
  return "<!doctype html><meta charset=utf-8><p>The Vela backtest loop view is not built. Run <code>npm run build:chart</code>.</p>";
}

function appDomain(): string | undefined {
  const override = process.env.LUXALGO_CHART_APP_DOMAIN;
  if (override === "none") return undefined;
  return override || undefined;
}

function resourceMeta() {
  const domain = appDomain();
  return {
    ui: {
      csp: { connectDomains: [], resourceDomains: [] },
      ...(domain ? { domain } : {}),
      prefersBorder: true,
    },
    "openai/widgetCSP": {
      connect_domains: [],
      resource_domains: [],
      redirect_domains: OPEN_LINK_DOMAINS,
    },
  };
}

export function registerQuantAppResources(server: McpServer): void {
  const meta = resourceMeta();

  registerAppResource(
    server,
    "Vela backtest card",
    BACKTEST_CARD_URI,
    {
      description:
        "Interactive Vela summary card for server-side Pine Script® backtests (normalized % equity curve and derived KPIs) and saved scripts.",
    },
    async () => ({
      contents: [
        {
          uri: BACKTEST_CARD_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: backtestCardHtml(),
          _meta: meta,
        },
      ],
    }),
  );

  registerAppResource(
    server,
    "Vela backtest loop",
    BACKTEST_LOOP_URI,
    {
      description:
        "Live Vela progress monitor for an autonomous Quant Backtest Loop with auto-refreshing attempts, elapsed time and ranked strategies.",
    },
    async () => ({
      contents: [
        {
          uri: BACKTEST_LOOP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: backtestLoopHtml(),
          _meta: meta,
        },
      ],
    }),
  );
}
