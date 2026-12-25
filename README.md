# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

**The AI understands and explains. Code decides, checks and proves.**

## Status

| Requirement | State |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API and order simulator | Done |
| M3 MCP server at `/mcp` | Done locally, not deployed |
| M4 Genie agent | Built and tested with a scripted model. Not yet tried with a live model |
| M5 Guardrails in code | Done for the API, MCP server and Genie |
| M6 Evals | Script ready with 50 cases. No results yet, because it has not run with a live model |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done: "my usual" finds past orders, most ordered first |
| G3 Live order tracking | Done, with server-sent events, in the chat and on the Orders page |
| Bonus: voice and Hinglish | Speak to Genie and it reads replies aloud. Listening uses the browser (not in Firefox). The voice comes from Sarvam if `SARVAM_API_KEY` is set, and otherwise from the browser. Genie is told to reply in the user's language |
| Extras | Group cart solver, attack lab at `/trust`, order replay at `/replay/{order_id}` |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and its trade-offs.

## Test logins

The password for all three is `twiggy-demo-2026`. They are shared, so another visitor may have changed their diet or allergies.
For a clean account, use the one-click demo or a test token.

| Email | Profile |
|---|---|
| `asha@twiggy.test` | Veg, peanut allergy, Bengaluru |
| `jinesh@twiggy.test` | Jain, Mumbai |
| `ravi@twiggy.test` | Non-veg, shellfish allergy, Chennai |

## Run it

Needs Node 22 or newer. No database to install: without `DATABASE_URL`, an embedded Postgres is created in `.data/`.

    npm install
    npm run dev        # http://localhost:3000
    npm test

Genie needs an AI key: copy `.env.example` to `.env` and set `GEMINI_API_KEY`, `GROQ_API_KEY` or both.
If Gemini fails, Genie switches to Groq.

For a real Postgres database, also set `DATABASE_URL` and run
`node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/db-setup.ts` once. Vercel builds do this by themselves.

`npm run check:race` places the same order many times at once on that database, then deletes its test users.
Result on Neon, 26 December 2026:

| Race | Result |
|---|---|
| One confirmation, 10 orders at once | 1 placed, 9 refused |
| One cart, 10 confirmations at once | 1 placed, 9 refused |
| Cart changed while ordering, 5 rounds | Every order matched its preview |

## Get a test token

    curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

Send it to `http://localhost:3000/mcp` (Streamable HTTP) as `Authorization: Bearer <token>`.
Members create their own token with `POST /api/tokens`.

## Tools

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`

## How Genie works

- Genie is an ordinary MCP client of `/mcp`, with the same 8 tools as Claude or Cursor. It has no private shortcuts.
- The model does not decide whether the user agreed. `src/agent/gate.ts` does: only a plain yes, straight after an
  order preview, makes `place_order` available, and code fills in the confirmation id.
- The server keeps the chat history. The browser sends only the new message, so nobody can fake a preview or a yes.
- The app shows order results from the server's answer, not from what the model says happened.

## Evals

    npm run evals                          # all 50 cases
    npm run evals -- --only sample-1       # cases whose id starts with this
    npm run evals -- --resume              # continue, for example after a rate limit

Each case is a full conversation with the real agent, MCP server and an embedded database. It uses all 40 sample intents from
the dataset and 10 of our own that need several messages. It reports task success, broken rules, average tool calls,
latency and cost, and writes `evals/RESULTS.md`.

The scorer reads the raw dataset and does not reuse the app's rules, so a bug in the rules cannot hide itself.
11 sample intents cannot be met by any safe, open restaurant in their city, such as soy-free Chinese food.
They pass if Genie explains that or offers a safe alternative.

**Results: none yet.** They will be added after the first run with a live model.

## Where things are

- `src/core` — the rules, as pure functions with no database and no AI
- `src/services` — accounts, catalogue, cart and the order gate
- `src/mcp` — the 8 tools and the MCP server
- `src/agent` — Genie: the yes-gate, MCP connection, models and instructions
- `src/app` — web and API routes
- `evals` — eval cases, scorer and report
- `tests` — safety tests, run through a real MCP client and a scripted model

## Assumptions

- `is_open` decides whether a restaurant takes orders. Opening hours are shown for information only.
- Riders travel in a straight line at 25 km/h. There are no fees on top of dish prices.
- A user who gives only a city gets the average position of that city's restaurants.
- Order status runs on a shortened, simulated timeline: delivered five minutes after ordering.

## AI usage log

- Claude Code (Claude Opus): planning, dataset checks, and writing the backend, MCP server, Genie agent, evals, screens and tests. A second Claude Code session designed and built the screens and dish drawings.
