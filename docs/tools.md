# Tools

Every tool the LuxAlgo MCP server registers, by area. Names are stable; every result is compact JSON with canonical URLs for citation. Back to the [README](../README.md).

## Which address does what

| Address | Used by | Notes |
| --- | --- | --- |
| `https://mcp.luxalgo.com/mcp` | Any MCP client | Every hosted tool: the live Vela chart, your Vela (watchlists, saved layouts, `chart_peek`), the Library, Edge Stats, prop firms, the Trade Journal and Market Trackers. Standard OAuth discovery. |
| `https://mcp.luxalgo.com/mcp/openai` | ChatGPT (the LuxAlgo app) | The same, trimmed to the plugin directory's rules: no prop-firm offers or promo codes, and no Market Trackers. |
| `https://claude.mcp.luxalgo.com/mcp` | Claude custom connector | Frozen while its directory review runs: the Library, Edge Stats, prop firms (trimmed the same way), the Trade Journal and Market Trackers (without the political datasets or name search). No live chart and no Vela account tools; results do not carry `chart_url`. Sign-in is requested only when an account tool is called ([why](https://github.com/anthropics/claude-ai-mcp/issues/1013)). |

## What you can ask

| Ask | What answers |
| --- | --- |
| "Show BTC on 4 hour candles with RSI and a line at 80,000. Now switch to ETH." | `chart_open`, `chart_command` (standard and ChatGPT addresses) |
| "Which Library indicators measure volatility? Open the first one on a chart." | `library_search`, then the indicator's `chart_url` on Vela |
| "Explain fair value gaps, then show me the Pine Script® source of the Fair Value Gap indicator." | `library_get_concept`, `library_get_source_code` |
| "How often does Bitcoin close green on a Monday?" | `edge_report` with the `day-of-week` preset |
| "With a 45% win rate at 2R, what are my odds on FTMO's 100K two-step?" | `propfirms_search_challenges`, `propfirms_simulate` |
| "Where did I lose money last month? Tag my worst trade 'chased'." | `journal_breakdown`, `journal_list_trades`, `journal_update_trade` (sign-in) |
| "Add SOL and ETH to my Majors watchlist." | `watchlists_list`, `watchlists_add_symbols` (sign-in; standard and ChatGPT addresses) |
| "Look at my chart in Vela: what do you see?" | `chart_peek` (sign-in; standard and ChatGPT addresses) |
| "Put NVDA on my Vela chart at 15 minutes, mark up the liquidity and fair value gaps, and walk me through it." | `vela_set_chart`, `vela_mark_up_chart` (sign-in; standard address) |
| "Have Quant write an RSI divergence indicator and save it to my scripts." | `quant_generate_pine_script` (sign-in; standard and ChatGPT addresses) |
| "Have Quant write a session VWAP with bands and put it on my chart." | `quant_generate_pine_script` with `add_to_chart` (sign-in; standard address) |
| "Add Smart Money Concepts to my Vela chart and take the RSI off." | `library_search`, `vela_add_indicator`, `vela_remove_indicators` (sign-in; standard address) |
| "In my most recent backtest loop, what was the best strategy and how did it backtest?" | `quant_list_backtest_loops`, `quant_get_backtest_loop_info`, `quant_get_backtest_loop_strategy` (sign-in; standard and ChatGPT addresses) |
| "What are my open positions across Alpaca and Kraken?" | `broker_positions` (local, your own read-only keys) |

## Live Vela charts

Live on the standard and ChatGPT addresses; never on the Claude address while its directory review runs. The chart shows in clients that display [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (ChatGPT today); elsewhere the tools answer in words. Self-hosted, they register with `LUXALGO_CHART_TOOLS=on` ([self-hosting.md](self-hosting.md#live-vela-charts)).

| Tool | Returns |
| --- | --- |
| `chart_open` | An interactive Vela chart in the chat (market, timeframe, indicators, levels, zones, range) and its `chart_id` |
| `chart_command` | Edits to the open chart, applied in place; what it now shows, in words, plus the numbers on screen for exchange-fed markets |
| `chart_sync` | Used by the chart view only, never by the model |

The chart streams crypto markets from exchanges (Hyperliquid, Binance) in the user's browser. Asked for a market it can't show here (a stock, a future, a forex pair: `AAPL`, `edgx:AAPL`, `fx:EURUSD`, `cme:ES1!`), `chart_open` and `chart_command` open nothing and answer in words with that market's Vela link (`chart_url`). In the chart's symbol search, a quiet line says stocks, futures and forex are on Vela, with an "Open in Vela" button that carries what was typed. Hyperliquid's HIP-3 perpetuals, among them its 24/7 stock perpetuals such as TSLA, are written with their dex, `hyperliquid:<dex>:<COIN>` (`hyperliquid:xyz:TSLA`) and open on the chart (the view bundles `@luxalgo/vela` 0.10.2); a bare `TSLA` is answered with the HIP-3 markets that list it, because Vela never picks a dex for a bare ticker. Every chart result tells the model that the live chart on screen is the answer, so it adds no chart pictures or links from the web.

## Library (public)

| Tool | Returns |
| --- | --- |
| `library_search` | One search over concepts (alias-aware) and indicators; indicator hits carry `chart_url` |
| `library_get_concept` | A concept page as markdown, plus its indicators, each with `chart_url` |
| `library_get_indicator` | An indicator's write-up, family, concepts, source availability and `chart_url` |
| `library_get_source_code` | Pine Script® source on demand: in full when publicly served, or the start of it (`complete: false`) where the app previews it to signed-out users |
| `library_list_concepts` | Concepts, paginated, optionally per family |
| `library_list_indicators` | Filtered, sorted, paginated indicators (family, concept, platform, tier) |
| `library_list_families` | The taxonomy with counts |
| `library_get_family` | A family hub as markdown, with its concepts |

## Edge Stats (public)

| Tool | Returns |
| --- | --- |
| `edge_symbols` | Covered symbols, session calendars, coverage windows, last build; each with `chart_url` |
| `edge_presets` | The precomputed questions, each stating what its number means |
| `edge_report` | One result with estimate, N, Wilson 95% CI, minimum-sample guards, stability split, per-year counts, distribution |

Every number arrives with its sample size. Computed nightly by the open-source [edge-stats](https://github.com/LuxAlgo/edge-stats) engine; opening-gap presets on round-the-clock markets are refused with the reason.

## Prop firms (public; the simulator runs inside the server)

| Tool | Returns |
| --- | --- |
| `propfirms_simulate` | Monte Carlo of your stats through a challenge's exact rules: pass probability with CI, killing rule, expected attempts and cost, EV, payout odds |
| `propfirms_simulate_trades` | The same from your real R-multiple trade series (block bootstrap keeps your streaks) |
| `propfirms_optimal_risk` | Pass-optimal vs EV-optimal risk per trade |
| `propfirms_compare` | One trader across up to 12 challenges, EV-sorted |
| `propfirms_pass_rates` | Reference odds per challenge, or a firm overview |
| `propfirms_validate_strategy` | One strategy screened across every simulatable challenge against a pass bar |
| `propfirms_list_simulatable` | Simulatable firms, or one firm's challenges |
| `propfirms_challenge_rules` | One challenge's encoded ruleset, editable and re-simulatable inline |
| `propfirms_search` | Firms by platform, market, payment, rating, country, with nested challenge and offer filters |
| `propfirms_get` | One firm's dossier: profile, challenges, live offers, page link |
| `propfirms_search_challenges` | Challenges by rules; natural queries such as "FTMO 2-step 100k" work |
| `propfirms_search_offers` | Current discounts and promo codes (not on the ChatGPT or Claude addresses) |

Simulations are distributions under stated assumptions, deterministic under seed, never predictions or financial advice. Engine: [prop-firm-sim](https://github.com/LuxAlgo/prop-firm-sim).

## Trade Journal and account (sign-in)

| Tool | Returns |
| --- | --- |
| `journal_list_accounts` | Journal accounts and the journal timezone (the first call: every `accounts` filter takes these ids) |
| `journal_overview` | The dashboard for a window: metrics, Edge Score, daily P&L, equity curve, open positions; optional comparison window |
| `journal_calendar` | One month of the P&L calendar |
| `journal_breakdown` | Closed trades by weekday, time of day, hold time, symbol, side, size, tag, rating, asset class |
| `journal_list_trades` | Trade summaries, filtered, sorted, keyset-paginated |
| `journal_get_trade` | One trade in full: fills, per-exit P&L, annotations |
| `journal_get_day` | One day's stats, trades and notes |
| `journal_list_tags` | Your tags, mistakes and playbooks with usage counts |
| `journal_search_notes` | Day and trade notes as one searchable stream |
| `journal_add_trade` | Log a trade by hand (fills into a manual or import account) |
| `journal_update_trade` | Annotate a trade: notes, tags, mistakes, playbook, rating, stop, target, reviewed |
| `journal_write_note` / `journal_update_note` | Add a day note, or edit or move one |
| `luxalgo_account` | Your plan, entitlements and profile basics |

These act only as you, on your own data, and the app validates every change. How sign-in works: [auth.md](auth.md).

## Watchlists, saved layouts, alerts and your open chart (sign-in)

Watchlists, saved layouts and `chart_peek` are live on the standard and ChatGPT addresses, and never on the Claude address while its directory review runs; self-hosted, they register with `LUXALGO_ACCOUNT_TOOLS=on`. The `alerts_*` tools also need `LUXALGO_ALERT_TOOLS=on`; on the hosted standard and ChatGPT addresses it is on.

| Tool | Returns |
| --- | --- |
| `watchlists_list` | Your watchlists, as Vela shows them, each symbol with its market and `chart_url` |
| `watchlists_create` | A new watchlist, optionally with its first symbols |
| `watchlists_add_symbols` / `watchlists_remove_symbols` | Add markets to a list, or take them out (the list itself stays) |
| `layouts_list` | Your saved Vela layouts, each with the link that opens it in Vela |
| `alerts_list` | Your Price Alerts and Custom Alerts in words, with how many are on against your plan |
| `alerts_create_price` | A Price Alert on a market and a level; draws the level on an open chart when given its `chart_id` |
| `alerts_create_custom` | A Custom Alert from a Vela built-in indicator or a Library indicator, after a history preview ("would have fired 12 times, about 0.4 per day"); `preview_only` creates nothing |
| `alerts_pause` / `alerts_resume` | Pause an alert, or turn it back on |
| `alerts_history` | When your alerts fired and whether each notification went out |
| `chart_peek` | A picture of the chart you have open in Vela, as you see it, with its market, timeframe and indicators in words and its `chart_url`; crypto charts fed by an exchange only (Binance, Binance.US, Coinbase, Hyperliquid), with your Vela tab open and visible |

Markets are named `source:TICKER` (`binance:BTCUSDT`, `hyperliquid:BTC`, `edgx:AAPL`, `fx:EURUSD`, `cme:ES1!`). Alerts notify your in-app channel (Vela on the web and the Vela app on your phone) when you have one, and say so plainly when they notify no one. Your plan sets the limits; nothing here deletes a watchlist, a layout or an alert. `chart_peek` asks your open Vela tab for its picture through the LuxAlgo app, which keeps nothing after the answer; for any market other than exchange-fed crypto it says so and sends no picture, and if no tab answers it asks you to open Vela at https://vela.luxalgo.com/chart, keep it visible and ask again in a minute.

## Your open Vela chart, changed by asking (sign-in)

Live on both the standard address (`https://mcp.luxalgo.com/mcp`) and the ChatGPT address (`https://mcp.luxalgo.com/mcp/openai`), and never on the Claude address while its directory review runs; self-hosted, they register with `LUXALGO_CHART_CONTROL_TOOLS=on`. These act on your own Hosted Vela (Web at `https://vela.luxalgo.com/chart` and Vela Desktop) across the markets Vela serves, not on the in-chat crypto preview (`chart_open` and `chart_command`). Each successful call uses a small amount of your Quant usage.

| Tool | Returns |
| --- | --- |
| `vela_read_chart` | What your Vela shows, in words: the layout, and each chart's market, timeframe, chart type, indicators, the dates on screen and its clock. Each indicator has an id, and one that is a saved script of yours its script id, so "change the indicator on my chart" is one read and one call to `quant_save_script` or `quant_generate_pine_script` |
| `vela_set_chart` | Changes your chart: the market, the timeframe, the chart type, the trading session, the price scale, the dates on screen and the multi-chart layout. Only what you asked for changes; it never adds or removes an indicator (`vela_add_indicator` and `vela_remove_indicators` do) |
| `vela_mark_up_chart` | Marks up your chart the way a professional would, from its own candles: fair value gaps, liquidity, market structure, order blocks, the dealing range, opening gaps, killzones and macros, key levels, support and resistance, trendlines, patterns. Vela finds the exact prices; the answer says what was found |
| `vela_draw_on_chart` | Draws levels, zones, trendlines, projection paths, channels, Fibonacci retracements, notes, time lines and positions at the times and prices given, as real drawings in Vela's house style |
| `vela_remove_drawings` | Removes drawings an assistant or Quant made: the groups named, or all of them. Never your own drawings |
| `vela_add_indicator` | Adds an indicator that already exists to your chart: one from the LuxAlgo Library, by its slug, or one of your saved scripts, by its id. It takes no Pine Script® and writes no indicator; a paid Library indicator your plan does not include, or a chart at your plan's tools per chart, adds nothing and says why |
| `vela_remove_indicators` | Takes indicators off your chart by the ids `vela_read_chart` gives them. Your saved scripts stay saved |
| `vela_get_indicator_settings` | One indicator's settings as its settings dialog shows them: each setting's name, kind, value and what it may hold. Changes nothing |
| `vela_set_indicator_settings` | Changes an indicator's settings by name (a length, a source, a toggle, a colour). Vela checks every value against what the indicator allows; one that does not fit changes nothing and says why |

Each asks your open Vela tab (Web or Desktop) through the LuxAlgo app. With Vela on screen it happens in front of you within seconds: the chart switches, a markup is drawn out stroke by stroke, and the tab says "Your AI changed this chart". When the assistant explains the parts of a markup or a drawing, you are walked through them on the chart, a bubble on each in turn. When Vela is not on screen (you are in another tab, talking to your assistant) a change is queued and applied the moment you look at Vela again, within 10 minutes; with several Vela tabs open, the one you used last is the one that changes.

Results are words and never carry candles. A markup returns the exact prices it found for a crypto chart fed by an exchange (Binance, Binance.US, Coinbase, Hyperliquid); for any other market it names what it found without prices, and the drawings sit at their exact levels on your chart. Your plan sets what a chart may show: a custom timeframe or a CME futures market it does not include changes nothing, and the answer names the limit.

## Paper trading (sign-in)

Self-hosted with `LUXALGO_PAPER_TOOLS=on`; off on the hosted addresses, and never on the Claude address while its directory review runs. Paper Trading by LuxAlgo is LuxAlgo's paper simulator: simulated money, never a broker, never live orders, never real money.

| Tool | Returns |
| --- | --- |
| `paper_account` | Your paper accounts: balance, equity, P&L and margin, open positions, working orders (with their ids) and the newest fills |
| `paper_propose_order` | A proposed market, limit or stop order with an exact quantity (optionally a stop loss and a take profit), checked and priced: estimated price, value and margin, plus a confirmation token. Places nothing |
| `paper_close_position` | A proposed close of a position at market, all of it or a percent, with a confirmation token. Places nothing |
| `paper_cancel_order` | A proposed cancel of a working order, with a confirmation token. Cancels nothing |
| `paper_place_order` | Carries out a proposal you approved, with its confirmation token and the order restated |

Every change is two steps and you decide in between: the assistant proposes, shows you the exact order and waits for your yes; only then does it call `paper_place_order`. The confirmation token works once, for that order and your account, for a few minutes; another order, a used or expired token, or none is refused and nothing is placed. `paper_place_order` is marked destructive, so chat apps that honour tool annotations ask you before it runs. The LuxAlgo app checks every account is one of your own paper accounts, and your risk limits and kill switch decide again when the order is placed. These tools never recommend trades.

## Quant: Pine Script® and backtest loops (sign-in)

Live on the standard and ChatGPT addresses, and never on the Claude address while its directory review runs; self-hosted and over stdio, they register with `LUXALGO_QUANT_TOOLS=on`. Quant is our coding agent, built into Vela; these tools let your AI assistant write, validate, save and backtest Pine Script® v6 and run autonomous Backtest Loops on your account.

| Tool | Returns |
| --- | --- |
| `quant_generate_pine_script` | A Pine Script® v6 indicator or strategy written from a prompt by Quant's own model, or a script changed in place (one you pass, or one of your saved scripts by its id), with a diff and `chart_url`. Quant checks every attempt with LuxAlgo's linter and fixes what fails; a script that passes is saved to your account. With `add_to_chart` (off by default) it is also put on your open Vela chart. Uses your Quant usage |
| `quant_validate_pine_script` | Whether a script is valid for LuxAlgo's linter, every error and warning with its position, and what the script declares. Uses a small amount of your Quant usage |
| `quant_save_script` | Lints and saves a Pine Script® v6 indicator, strategy or library directly to your Vela account (`Indicators → My Scripts`), returning a one-click auto-loading `chart_url` and rendering the inline `ui://vela/backtest-card` widget. Ideal for Bring Your Own AI workflows so your Quant usage stretches up to 2× further. Optional `add_to_chart` plots it live on your open Vela chart. Uses a small amount of your Quant usage |
| `quant_backtest_script` | A single server-side Pine Script® strategy backtest on LuxAlgo's market data across crypto, US stocks & ETFs, forex, commodities and 22 Index CFDs (derived statistics and normalized percent equity curve only; no raw bars or trade list; CME futures backtests stay inside Vela due to exchange licensing). Auto-saves by default (`save: true`), supports `add_to_chart`, returns a one-click `chart_url` and renders the inline `ui://vela/backtest-card` widget. Uses your Quant usage |
| `quant_search_user_scripts` | Your own scripts, the ones Quant wrote for you (in Vela or through these tools) and the ones you saved from the code editor or `quant_save_script`: id, name, kind, origin, dates. No source |
| `get_user_script` | One of your scripts in full, by its id |
| `quant_plan_backtest_loop` | A backtest loop's plan from a prompt (markets, range, criteria, capital, time limit, Quant's estimate of the odds; CME futures stay inside Vela) and a `plan_id`. Starts nothing; the planning call uses a little Quant usage |
| `quant_start_backtest_loop` | Starts the loop of a plan you approved, by its `plan_id`, returns its loop id and `report_url`, and renders the auto-refreshing `ui://vela/backtest-loop` widget |
| `quant_stop_backtest_loop` | Stops a loop: it ends after the attempt it is on and keeps what it found |
| `quant_list_backtest_loops` | Your loops, newest first, with their ids, status and whether each is active |
| `quant_get_backtest_loop_info` | Where a loop stands: its status, why it stopped, how many strategies it found against how many the plan asked for, attempts, time used, top ranked strategies (`strategies`, `best_strategy_id`), and `report_url`. Renders the live `ui://vela/backtest-loop` widget |
| `quant_get_backtest_loop_strategy` | One strategy a loop found, by its id: whether it meets every criterion, what it does, its Pine Script® source, and each market's backtest on the data it was developed on and on the data held out from it (every criterion against its threshold, net profit, profit factor, trades, win rate, drawdown, Sharpe, Sortino, CAGR, buy and hold). No trade list or equity curve. Uses no Quant usage |
| `quant_loop_sync` | App-only tool used by the `ui://vela/backtest-loop` widget to refresh live loop telemetry every 12 seconds; hidden from the model |

Write Pine Script® v6 directly with your own AI, validate it with `quant_validate_pine_script`, and save or backtest it with `quant_save_script` / `quant_backtest_script` to stretch your Quant usage up to 2× further without spending Quant generation tokens. Use `quant_generate_pine_script` whenever you want Quant's own model to author or repair a script.

A backtest loop is an autonomous run in which Quant writes and backtests strategy versions until enough of them meet the plan's criteria. It runs on LuxAlgo's servers for up to the plan's time limit, whether or not your chat stays open, and every attempt uses your Quant usage until it ends or you stop it; that is why starting one is two steps (plan, then start on your yes) and why `quant_start_backtest_loop` is marked destructive, so chat apps that honour tool annotations ask you before it runs. Planning and starting return ids, not strategies, since a loop takes minutes to hours; you ask for the results afterwards. "What was the best strategy in my most recent loop?" is three calls: `quant_list_backtest_loops` (newest first), `quant_get_backtest_loop_info` for that loop's `best_strategy_id`, and `quant_get_backtest_loop_strategy` for its code and backtests. Best means a strategy that meets every criterion on every market, held-out data included; while none does, it is the closest attempt, and the result says so. Putting a strategy on a chart, comparing them, every trade and resuming a stopped loop are in Vela, in the loop's Loop Report (the `report_url` in each result). Backtest loops run on the Ultimate and Ultra plans; the LuxAlgo app decides, and meters all usage. On the hosted addresses one generation or planning call has 180 seconds by default (`LUXALGO_QUANT_SECONDS`, 15 to 240, within the 300 second function limit). Backtests are history under the plan's assumptions, never predictions or financial advice.
## Brokers (local stdio only)

| Tool | Returns |
| --- | --- |
| `broker_setup` | Supported brokers, their env vars (set or unset, never values), read-only key guides |
| `broker_accounts` | Connected accounts: broker, currency, equity, cash |
| `broker_positions` | Open positions with market value, asset class, entry price |
| `broker_trades` | Trade history, newest first |
| `broker_stats` | Total and per-broker equity, top positions, FIFO win rate and realized P&L |
| `broker_refresh` | Re-fetch now, past the 5-minute cache |

Read-only by construction, via [broker-sdk](https://github.com/LuxAlgo/broker-sdk): it has no trading endpoints, and per-broker failures are reported, never dropped. Setup: [self-hosting.md](self-hosting.md#local-stdio).

## Market Trackers (public)

On the standard address, the Claude address and stdio; not on the ChatGPT address.

| Tool | Returns |
| --- | --- |
| `trackers_datasets` | Every dataset's rows, freshness and years; with `dataset`, its fields, filters, caveats and dump URLs |
| `trackers_query` | One dataset by ticker, text, field values and date range |
| `trackers_latest` | A dataset's newest daily delta |
| `trackers_ticker` | One ticker across every ticker-bearing dataset for a year |

The public record of US markets from primary sources: congressional trades, insider filings, 13F holdings, federal contracts, lobbying, short-sale volume, patents, clinical trials, FDA events, CFTC positioning and more, read from the CC0 dumps of [market-trackers](https://github.com/LuxAlgo/market-trackers) with a primary-source link on every row. Data only: no signals or scores.
