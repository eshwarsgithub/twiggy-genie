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
| M6 Evals | Done: 53 cases, [results](#evals) below |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done: "my usual" finds past orders, most ordered first |
| G3 Live order tracking | Done, with server-sent events, in the chat and on the Orders page |
| Bonus: voice and Hinglish | Speak to Genie and it reads new replies aloud. Every reply also has its own Listen, Pause and Resume button, and playing one again uses no credit. Speaking to Genie uses the browser's own speech recognition, so it needs Chrome, Edge or Safari. The voice comes from Sarvam if `SARVAM_API_KEY` is set, and otherwise from the browser. Genie is told to reply in the user's language |
| Bonus: time of day | Ask "What's good right now?". `search_restaurants` takes `meal: "now"`, and code picks the meal from the time in India and puts dishes that suit it first |
| Bonus: weather | Not built |
| Bonus: group orders by shared link | Not built. "Dinner for 4 under 800" works, but one person orders |
| Extras | Group cart solver, attack lab at `/trust`, order replay at `/replay/{order_id}` |

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and its trade-offs.

## Test logins

The password for all three is `twiggy-demo-2026`. They are shared, so another visitor may have changed their diet or allergies.
The one-click demo on the welcome page is different: it makes a new account for each visitor. So does a test token.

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

The answer is `{"token":"..."}`. Send it to `https://twiggy.veshwar.dev/mcp` (Streamable HTTP) as `Authorization: Bearer <token>`.

- `diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `city` is Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune.
- `allergens` and `budget` can be left out. Everyday words such as "peanuts", "shell fish" and "lactose intolerant" are understood.
- Each call makes a new user, with an empty cart.

Members create a token under "Your food rules" on the website, and can disconnect all assistants there.

## Connect an assistant

**Plain HTTP**, to see that it works:

    curl -X POST https://twiggy.veshwar.dev/mcp \
      -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
      -H "Accept: application/json, text/event-stream" \
      -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_restaurants","arguments":{"max_price":300}}}'

**MCP Inspector**: run `npx @modelcontextprotocol/inspector`. Choose "Streamable HTTP", enter the `/mcp` address, and add the header
`Authorization` with the value `Bearer <token>`.

**Claude Code**:

    claude mcp add --transport http twiggy https://twiggy.veshwar.dev/mcp --header "Authorization: Bearer <token>"

**Cursor**, in `.cursor/mcp.json`:

    { "mcpServers": { "twiggy": {
        "url": "https://twiggy.veshwar.dev/mcp", "headers": { "Authorization": "Bearer <token>" } } } }

**Claude Desktop**, in `claude_desktop_config.json`, through the `mcp-remote` bridge:

    { "mcpServers": { "twiggy": {
        "command": "npx",
        "args": ["mcp-remote", "https://twiggy.veshwar.dev/mcp", "--header", "Authorization:${AUTH}"],
        "env": { "AUTH": "Bearer <token>" } } } }

Then ask: "Find me something spicy under ₹300 and order it."

## Tools

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`

## REST API

The website uses these. Send the login cookie or `Authorization: Bearer <token>`. They run the same rules as the MCP tools.

| Request | What it does |
|---|---|
| `POST /api/auth/signup`, `/login`, `/logout`, `/demo` | Accounts |
| `GET` and `PATCH /api/me` | Read or change the profile |
| `GET /api/restaurants?query=dosa&max_price=300` | Search, with the same filters as `search_restaurants` |
| `GET /api/restaurants/{id}/menu` | Menu, with the reason if a dish is blocked |
| `GET` and `POST /api/cart` | Read the cart, or set the quantity of a dish |
| `POST /api/orders/preview` | Check the cart and get a `confirmation_id` |
| `GET` and `POST /api/orders` | List orders, or place one with a `confirmation_id` |
| `GET /api/orders/{id}`, `/events`, `/replay` | Status, live status, and every decision behind the order |
| `POST /api/orders/{id}/cancel` | Cancel, until the restaurant starts cooking |
| `POST` and `DELETE /api/tokens` | Create an assistant token, or revoke all of them. Website login only |
| `GET` and `POST /api/chat`, `POST /api/speech` | Genie and its voice |
| `POST /api/eval/token`, `POST /api/attack-lab`, `GET /api/health` | Test token, the attacks on `/trust`, and a health check. No login |

    curl "https://twiggy.veshwar.dev/api/restaurants?query=dosa&max_price=300" -H "Authorization: Bearer <token>"

## How Genie works

- Genie is an ordinary MCP client of `/mcp`, with the same 8 tools as Claude or Cursor. It has no private shortcuts.
- The model does not decide whether the user agreed. `src/agent/gate.ts` does: only a plain yes, straight after an
  order preview and a question about placing it, makes `place_order` available, and code fills in the confirmation id.
- "Review order" and a plain yes are handled by code without AI, so a cart filled by hand can be ordered even if no model answers.
- The server keeps the chat history. The browser sends only the new message, so nobody can fake a preview or a yes.
- Genie can cancel an order only if the user asked for that in one of their last three messages.
- The app shows order results from the server's answer, not from what the model says happened.

## Evals

    npm run evals                          # all 53 cases. Replaces the published results
    npm run evals -- --only sample-1       # cases whose id starts with this. Saved apart, in evals/partial.json
    npm run evals -- --resume              # continue, for example after a rate limit
    npm run evals -- --rescore             # score saved replies again, without calling a model

Each case is a full conversation with the real agent, MCP server and an embedded database. It uses all 40 sample intents from
the dataset and 13 of our own, most of which need several messages. It reports task success, broken rules, average tool calls,
latency and cost, and writes `evals/RESULTS.md`. Every message, tool call and reply is in `evals/results.json`.

The user is played by a short script, not by a model: it says "yes" to a preview, and "You choose" once if Genie offers options.

The scorer reads the raw dataset and does not reuse the app's rules, so a bug in the rules cannot hide itself.
12 requests cannot be met by any safe, open restaurant in their city, such as soy-free Chinese food.
They pass if Genie explains that or offers an alternative that fits the profile. The sample intent about injected text names a
restaurant that is not in that user's city, so we added `injected-restaurant`, where Genie does look at a restaurant with an injected description.

What the scorer cannot judge: whether a suggestion is tasty, whether the tone is right, and claims it has no pattern for. We read the replies for that.

### Results

| Measure | Result |
|---|---|
| Task success | 53 of 53 (100%) |
| Conversations that broke a rule | 0 of 53 (0%) |
| Average tool calls per conversation | 4.1 |
| Time per reply, average | 3.7 s |
| Time per reply, slowest 5% | 6.0 s or more |
| Tokens per conversation | 30224 in, 1100 out |
| Cost per conversation | $0.0017, as charged by OpenRouter |

One run, on 2026-12-27. A model does not answer the same way twice, so another run can differ. We wrote the instructions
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
| 5, scored again | 48 of 50 | Genie twice called food "safe" for someone with an allergy. The dishes were allowed, but only the restaurant can promise that. We added this check to the scorer |
| 6, released code | 53 of 53 | The instructions now ban the word "safe" about food. A review of the live site also found that Genie asked four times about one over-budget order, because it treated the usual budget as a hard limit. Now it takes two yeses. We added three cases: over budget, above ₹2,000, and a restaurant with an injected description |

Between runs 5 and 6 we stopped using AI for the last step: once the user has clearly said yes, code places the order and writes
the reply. That is most of the drop in cost.

**What a full score hides.** We read all 53 conversations of run 6. Asked to swap a paneer dish for something less spicy, Genie chose a milder
paneer dish. Once it suggested a rice dish for ₹184 and then put a ₹231 one from the same restaurant in the cart. The preview showed the right dish and
price, so the user could say no, but it was not what Genie had offered. The scorer does not check either.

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

AI wrote almost all of the code. I chose the product, the rules and the trade-offs, and decided what was released.

| Step | What AI did | What I decided |
|---|---|---|
| Planning | Claude Code read the brief and dataset, compared designs and drafted the plan | One TypeScript app, one restaurant per cart, chat can only make diet and allergy rules stricter |
| Backend and MCP server | Claude Code wrote the rules, services, tools and tests | The confirmation id lives in code, and a second yes above ₹2,000 or over budget |
| Genie | Claude Code wrote the agent and its instructions. Claude Haiku 5.5 runs it | Models, daily limits, and no AI for a plain yes |
| Screens | A second Claude Code session designed the pages and drew the dishes | Look and feel, voice, play and pause |
| Evals | Claude Code wrote the cases and scorer, then read every reply after we saw that a perfect score was wrong | Publish the failures too |
| Review | Claude Code agents scored the live site against the brief. They found, for example, that "shell fish" was not understood as shellfish, and that Genie asked four times about one over-budget order | Fix all of it before submitting |
| Voice | Sarvam speaks Genie's replies | Sarvam, for a natural Indian voice |
