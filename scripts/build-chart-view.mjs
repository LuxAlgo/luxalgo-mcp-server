/*
  Builds all self-contained MCP App HTML views into dist/chart/:
    - dist/chart/vela-chart.html          (ui://vela/chart — Vela OSS core + exchanges)
    - dist/chart/vela-backtest-card.html  (ui://vela/backtest-card — backtest & saved script card)
    - dist/chart/vela-backtest-loop.html  (ui://vela/backtest-loop — live backtest loop monitor)

  Every view bundles its JS and CSS inline so no CDN or external asset domain is
  required. Usage: npm run build:chart (run automatically by `vercel-build`).
*/
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const marker = "/*__BUNDLE__*/";
const cssMarker = "/*__WIDGET_CSS__*/";
const widgetCSS = await readFile(join(root, "view", "widget.css"), "utf8");
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

// The Vela version the chart view bundles: the server reads it (tools/chart/tools.ts, chartViewVelaVersion)
// to know what the view can chart, e.g. Hyperliquid HIP-3 perpetuals from Vela 0.10.2 on.
const velaVersion = JSON.parse(
  await readFile(join(root, "node_modules", "@luxalgo", "vela", "package.json"), "utf8"),
).version;
if (!/^[0-9A-Za-z.+-]{1,40}$/.test(velaVersion)) {
  throw new Error(`unexpected @luxalgo/vela version "${velaVersion}"`);
}

const VIEWS = [
  {
    label: `chart view (Vela ${velaVersion})`,
    entry: join(root, "view", "chart", "main.ts"),
    template: join(root, "view", "chart", "index.html"),
    out: join(root, "dist", "chart", "vela-chart.html"),
    injectVelaMeta: true,
  },
  {
    label: "backtest card view",
    entry: join(root, "view", "backtest-card", "main.ts"),
    template: join(root, "view", "backtest-card", "index.html"),
    out: join(root, "dist", "chart", "vela-backtest-card.html"),
    injectVelaMeta: false,
  },
  {
    label: "backtest loop view",
    entry: join(root, "view", "backtest-loop", "main.ts"),
    template: join(root, "view", "backtest-loop", "index.html"),
    out: join(root, "dist", "chart", "vela-backtest-loop.html"),
    injectVelaMeta: false,
  },
];

for (const view of VIEWS) {
  const result = await build({
    entryPoints: [view.entry],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    legalComments: "none",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "warning",
  });

  // An inline <script> ends at the first "</script" anywhere in its text.
  const js = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const template = await readFile(view.template, "utf8");
  if (!template.includes(marker)) {
    throw new Error(`${view.template} lost its bundle marker`);
  }

  if (!template.includes(cssMarker)) {
    throw new Error(`${view.template} lost its shared CSS marker`);
  }
  let html = template.replace(cssMarker, () => widgetCSS);
  if (view.injectVelaMeta) {
    html = html.replace("<head>", () => `<head>\n    <meta name="vela-version" content="${velaVersion}" />`);
  }
  html = html.replace(marker, () => js);

  await mkdir(dirname(view.out), { recursive: true });
  await writeFile(view.out, html);
  console.log(`${view.label}: ${view.out} — ${kb(Buffer.byteLength(html))} raw, ${kb(gzipSync(html).length)} gzipped`);
}
