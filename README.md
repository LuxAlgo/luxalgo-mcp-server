<a href="https://mcp.luxalgo.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/cover-dark.png">
    <source media="(prefers-color-scheme: light)" srcset=".github/assets/cover-light.png">
    <img alt="Vela, in ChatGPT, Claude and any agent. Vela by LuxAlgo." src=".github/assets/cover-dark.png" width="100%">
  </picture>
</a>

# LuxAlgo MCP

**Quant and Vela, inside your own AI.** Connect your AI assistant or coding agent to [Vela](https://vela.luxalgo.com/chart), the next-generation charting platform by LuxAlgo, and **Quant**, our coding agent for Pine Script® v6, multi-asset backtests and autonomous Backtest Loops.

[![npm](https://img.shields.io/npm/v/@luxalgo/mcp?style=flat-square&label=npm&labelColor=0a0a0a&color=35a2de)](https://www.npmjs.com/package/@luxalgo/mcp)
[![MCP Registry](https://img.shields.io/badge/MCP_Registry-io.github.LuxAlgo%2Fluxalgo--mcp--server-9200ff?style=flat-square&labelColor=0a0a0a)](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.LuxAlgo/luxalgo-mcp-server)
[![License: MIT](https://img.shields.io/badge/license-MIT-ededed?style=flat-square&labelColor=0a0a0a)](LICENSE)

## Right here in your chat

<img alt="A live BTC 4 hour Vela chart with RSI and a level at 80,000, opened from one sentence inside a chat" src="docs/images/vela-chart-in-chat.png" width="100%">

- **Bring Your Own AI for Pine Script® v6.** Write Pine Script® v6 directly with your own AI, validate it with LuxAlgo's official linter (`quant_validate_pine_script`), save straight to Vela `Indicators → My Scripts` (`quant_save_script`), and run server-side strategy backtests across US stocks, CME futures, forex, commodities, 22 Index CFDs and crypto (`quant_backtest_script`) — stretching your Quant usage up to 2× further.
- **Interactive inline Vela widgets.** Backtests and saved scripts render crisp inline cards (`ui://vela/backtest-card`) with normalized percent equity curves (in-sample and held-out), derived KPIs and one-click **Open on Vela Chart** buttons. Autonomous Backtest Loops on Ultimate and Ultra plans render live auto-refreshing progress monitors (`ui://vela/backtest-loop`).
- **Open a live in-chat crypto chart from a sentence.** "Show BTC on 4 hour candles with RSI and a line at 80,000." Runs on the open-source core of Vela by LuxAlgo for crypto from Hyperliquid and Binance plus Hyperliquid's 24/7 stock perpetuals such as TSLA (`chart_open`, `chart_command`).
- **The Library.** 800+ indicators and 800+ concepts, with Pine Script® source where it is published and a link that opens each indicator on a Vela chart.
- **Session statistics.** Gap fills, opening-range breakouts, weekday effects, each with its sample size and a 95% confidence interval: historical frequencies, never predictions.
- **Prop firm simulations.** Your stats or real trades through a firm's exact rules: the chance you pass, the likely cost and the rule that ends most attempts.

Interactive widgets show in clients that display MCP Apps (ChatGPT and supporting MCP hosts).

## Inside your Hosted Vela

Sign in with LuxAlgo and your AI works directly inside your open Hosted Vela chart (Web at [vela.luxalgo.com/chart](https://vela.luxalgo.com/chart) and Vela Desktop) across every market Vela serves:

- reads and changes **markets, timeframes, chart types (including orderflow Footprint and TPO), scales and multi-chart layouts** (`vela_read_chart`, `vela_set_chart`);
- marks up **fair value gaps, liquidity, order blocks, market structure and key levels** from the chart's candles with walkthrough bubbles (`vela_mark_up_chart`, `vela_draw_on_chart`);
- adds, removes and tunes **LuxAlgo Library indicators and your saved Pine Script® scripts** (`vela_add_indicator`, `vela_remove_indicators`, `vela_get_indicator_settings`, `vela_set_indicator_settings`, plus `add_to_chart` from Quant);
- manages your **watchlists**, **saved layouts**, **chart snapshots** (`chart_peek`) and **Trade Journal**.

It never places live trades, moves money or gives investment advice.

## Add it

| Where | How | What you get |
| --- | --- | --- |
| **ChatGPT** | The approved LuxAlgo app: open **Plugins** in ChatGPT, search **LuxAlgo**, add it. | Quant, inline backtest & loop widgets, Hosted Vela chart control, in-chat crypto charts, Library, Edge Stats, Prop Firm Sim, watchlists, layouts & Trade Journal |
| **Claude** | **Customize** > **Connectors** > **+** > **Add custom connector**: `https://claude.mcp.luxalgo.com/mcp` | The Library, prop firm simulations, session statistics and your Trade Journal; no chart, Quant or Vela control tools on this address yet |
| **Claude Code** | `claude mcp add --transport http luxalgo https://mcp.luxalgo.com/mcp` | Everything above plus Market Trackers |
| **Codex** | `codex mcp add luxalgo --url https://mcp.luxalgo.com/mcp` | Everything above plus Market Trackers |
| **Cursor, VS Code, any client** | `https://mcp.luxalgo.com/mcp` ([Cursor](https://cursor.com/en/install-mcp?name=luxalgo&config=eyJ1cmwiOiJodHRwczovL21jcC5sdXhhbGdvLmNvbS9tY3AifQ==) · [VS Code](https://vscode.dev/redirect/mcp/install?name=luxalgo&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcp.luxalgo.com%2Fmcp%22%7D) one-click) | Everything above; inline widgets where the client shows MCP Apps |
| **Your machine** | `npx -y @luxalgo/mcp` ([setup](docs/self-hosting.md#local-stdio)) | The Library, session statistics, prop firm simulations and your Trade Journal, plus read-only broker accounts; keys stay on your machine |

No API key. Signing in with LuxAlgo is asked only for your own data: Quant, your Hosted Vela and your Trade Journal.

## Build your own Vela

The chart is Vela's open-source core: [`@luxalgo/vela`](https://www.npmjs.com/package/@luxalgo/vela), a WebGL2 charting library under Apache-2.0. Docs at [velacharts.dev](https://velacharts.dev), code at [github.com/LuxAlgo/Vela](https://github.com/LuxAlgo/Vela). Pair it with `library_get_source_code` to run any published Library indicator on your own chart.

<details>
<summary><b>A Library indicator on your own chart, in two script tags</b></summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/vela-supertrend-dark.png">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/vela-supertrend-light.png">
  <img alt="The Library's SuperTrend indicator, fetched through library_get_source_code, running on a Vela chart" src=".github/assets/vela-supertrend-dark.png" width="100%">
</picture>

<sub>The Library's <a href="https://www.luxalgo.com/library/indicator/supertrend/">SuperTrend</a> source as returned by <code>library_get_source_code</code>, executed by <code>@luxalgo/vela-pinets</code> on a <code>@luxalgo/vela</code> 0.6 chart in headless Chromium. The bars are a labelled synthetic sample.</sub>

`source` is the `source` field of a `library_get_source_code` result:

```html
<div id="chart" style="height: 480px"></div>
<script src="https://cdn.jsdelivr.net/npm/@luxalgo/vela@0.6.15/dist/vela.global.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@luxalgo/vela-pinets@0.2.10/dist/vela-pinets.global.min.js"></script>
<script>
  const chart = new Vela.Vela('#chart', { data: bars, timeframe: '1D', theme: 'dark' }); // bars: [{ time, open, high, low, close, volume? }]
  chart.registerEngine('pine', new VelaPinets.PineEngine());
  chart.addIndicator(source);
</script>
```

With a bundler: `import { Vela } from '@luxalgo/vela'` and `import { PineEngine } from '@luxalgo/vela-pinets'`; see the [quickstart](https://github.com/LuxAlgo/Vela/blob/main/docs/user/quickstart.md). Pine Script® runs through [PineTS](https://github.com/LuxAlgo/PineTS), our open-source runtime (AGPL-3.0, licensed separately). Vela's attribution mark stays on unless you show equivalent attribution next to the chart; see its [NOTICE](https://github.com/LuxAlgo/Vela/blob/main/NOTICE).

</details>

## Reference

- **[Every tool](docs/tools.md)**, by area, with example asks and which address serves what.
- **[Run it yourself](docs/self-hosting.md)**: the live charts, stdio with broker keys, Docker, HTTP, environment variables, architecture.
- **[Sign-in and privacy](docs/auth.md)**: OAuth 2.1 with the LuxAlgo app. This server holds no plan checks; the app decides what your account can see, exactly as on the web.
- **[Changelog](CHANGELOG.md)** · **[Security](SECURITY.md)**

<details>
<summary><b>Contributing</b></summary>
<br>

```bash
npm install
npm run typecheck && npm run build
npm test                 # smoke suite over stdio (live endpoints); --only library,edge for a subset
npm run test:http        # the same suite against a running HTTP entry
npm run test:parity      # simulator tools against the upstream engine
npm run test:trackers    # offline checks of the Market Trackers engine
```

Adding a tool: read [AGENTS.md](AGENTS.md) and [docs/auth.md](docs/auth.md) first. Pull requests target `dev`; commits are signed off (`git commit -s`, checked by CI).

</details>

## License

Code is [MIT](LICENSE) © LuxAlgo Global, LLC. Library content and Pine Script® sources keep their own licenses; see [NOTICE](NOTICE). LuxAlgo and Vela are trademarks of LuxAlgo Global, LLC; see [TRADEMARKS.md](TRADEMARKS.md). Nothing this server returns is investment advice: simulations are modeled estimates and statistics are historical frequencies, and a prop firm's own page is authoritative for its current rules.

<div align="center">
<br>
<b>LuxAlgo, makers of Vela.</b><br>
<a href="https://www.luxalgo.com">luxalgo.com</a> · <a href="https://vela.luxalgo.com/chart">Open Vela</a> · <a href="https://github.com/LuxAlgo">GitHub</a>
</div>
