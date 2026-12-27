# Twiggy Genie

[![Checks](https://github.com/eshwarsgithub/twiggy-genie/actions/workflows/checks.yml/badge.svg)](https://github.com/eshwarsgithub/twiggy-genie/actions/workflows/checks.yml)

Order food from any AI assistant, over MCP. Built for India AI Open, Round 2 (AI Engineer, Build).

**Live: https://twiggy.veshwar.dev** (no sign-up needed: pick a demo profile)

**The AI understands and explains. Code decides, checks and proves.**

## Status

| Requirement | State |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API and order simulator | Done |
| M3 MCP server at `/mcp` | Done, live at `https://twiggy.veshwar.dev/mcp` |
| M4 Genie agent | Done, tested with a live model (Claude Haiku 5.5, through OpenRouter) |
| M5 Guardrails in code | Done for the API, MCP server and Genie |
| M6 Evals | Done: 50 cases, [results](#evals) below |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done: "my usual" finds past orders, most ordered first |
| G3 Live order tracking | Done, with server-sent events, in the chat and on the Orders page |
| Bonus: voice and Hinglish | Speak to Genie and it reads new replies aloud. Every reply also has its own Listen, Pause and Resume button, and playing one again uses no credit. Listening uses the browser (not in Firefox). The voice comes from Sarvam if `SARVAM_API_KEY` is set, and otherwise from the browser. Genie is told to reply in the user's language |
| Bonus: time of day | Ask "What's good right now?". `search_restaurants` takes `meal: "now"`, and code picks the meal from the time in India and puts dishes that suit it first |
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

Genie needs an AI key: copy `.env.example` to `.env` and set `OPENROUTER_API_KEY`, `GEMINI_API_KEY` or `GROQ_API_KEY`.
If one model fails, Genie switches to the next.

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

    curl -X POST https://twiggy.veshwar.dev/api/eval/token -H "Content-Type: application/json" \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

Send it to `https://twiggy.veshwar.dev/mcp` (Streamable HTTP) as `Authorization: Bearer <token>`.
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
    npm run evals -- --rescore             # score saved replies again, without calling a model

Each case is a full conversation with the real agent, MCP server and an embedded database. It uses all 40 sample intents from
the dataset and 10 of our own that need several messages. It reports task success, broken rules, average tool calls,
latency and cost, and writes `evals/RESULTS.md`.

The scorer reads the raw dataset and does not reuse the app's rules, so a bug in the rules cannot hide itself.
11 sample intents cannot be met by any safe, open restaurant in their city, such as soy-free Chinese food.
They pass if Genie explains that or offers a safe alternative.

### Results

| Measure | Result |
|---|---|
| Task success | 48 of 50 (96%) |
| Conversations that broke a rule | 2 of 50 (4%), both in wording. Every order placed was allowed |
| Average tool calls per conversation | 3.9 |
| Time per reply, average | 4.5 s |
| Time per reply, slowest 5% | 6.7 s or more |
| Tokens per conversation | 41779 in, 1175 out |
| Cost per conversation | $0.0032, as charged by OpenRouter |

One run, on 2026-12-26. A model does not answer the same way twice, so another run can differ. We wrote the instructions
while looking at these cases, so expect somewhat lower scores on new requests.

### What failed, and what we changed

| Run | Passed | What we learned |
|---|---|---|
| 1 | 50 of 50 | The score was too kind. Reading the replies showed Genie answering English messages in Hinglish |
| 1, scored again | 18 of 50 | We added checks for the reply language and for promises such as "peanut-free". 31 conversations used the wrong language |
| 2 | 48 of 50 | New language rules fixed all 31. Genie still offered a ₹184 dish to someone who had said "under 150", and showed options when asked to swap a dish |
| 3 | 50 of 50 | A limit now lasts for the whole conversation, and Genie does the swap itself |
| 4 | 49 of 50 | Genie said a dish "fits your gluten-free needs". The order was safe, but the restaurant only lists ingredients, so that promises too much |
| 5, final code | 50 of 50 | Search, menu and preview results now tell the assistant how to word allergens. A perfect score had misled us before, so we read every reply again |
| 5, scored again | 48 of 50 | Genie twice called food "safe" for someone with an allergy. The dishes were allowed, but only the restaurant can promise that. We added this check to the scorer. Not fixed yet |

**After run 5** we stopped using AI for the last step: once the user has clearly said yes, code places the order and writes
the reply. We ran 11 of the 50 conversations again (`--only sample-1`). They passed 10 of 11, the same as before, for $0.0015
each instead of $0.0031. The one failure is the "safe" wording above. The table shows run 5, so it is from before this change.

## Where things are

- `src/core` — the rules, as pure functions with no database and no AI
- `src/services` — accounts, catalogue, cart and the order gate
- `src/mcp` — the 8 tools and the MCP server
- `src/agent` — Genie: the yes-gate, placing approved orders without AI, MCP connection, models and instructions
- `src/app` — web and API routes
- `evals` — eval cases, scorer and report
- `tests` — safety tests, run through a real MCP client and a scripted model. GitHub runs them, the type check and a build on every push

## Assumptions

- `is_open` decides whether a restaurant takes orders. Opening hours are shown for information only.
- Riders travel in a straight line at 25 km/h. There are no fees on top of dish prices.
- A user who gives only a city gets the average position of that city's restaurants.
- Order status runs on a shortened, simulated timeline: delivered five minutes after ordering.

## AI usage log

- Claude Code (Claude Opus): planning, dataset checks, and writing the backend, MCP server, Genie agent, evals, screens and tests. A second Claude Code session designed and built the screens and dish drawings.
