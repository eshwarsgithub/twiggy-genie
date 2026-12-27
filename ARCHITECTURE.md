# Architecture

One idea shapes everything: **the AI understands and explains; code decides, checks and proves.**
A model can be fooled, so nothing that matters depends on it behaving well.

```mermaid
flowchart LR
  subgraph Clients
    Web[Web app]
    Other[Claude, Cursor, eval harness]
  end
  subgraph App[One Next.js app]
    Genie[Genie agent]
    Gate{{Yes-gate}}
    MCP["/mcp: 8 typed tools"]
    REST[REST API]
    Services[Services: accounts, catalogue, cart, orders]
    Core[Core rules: pure functions]
  end
  LLM[Claude Haiku 5.5, Gemini and Nemotron as backups]
  DB[(Postgres)]

  Web -- chat --> Genie
  Web -- buttons --> REST
  Genie <--> LLM
  Genie --> Gate -- MCP over HTTP --> MCP
  Other -- bearer token --> MCP
  MCP --> Services
  REST --> Services
  Services --> Core
  Services --> DB
```

Genie is an ordinary MCP client. It uses the same endpoint and tools as any other assistant and has no private route
to the database, so testing the MCP server also tests what Genie can do.

## How an order happens

```mermaid
sequenceDiagram
  participant U as User
  participant A as Any assistant
  participant T as Twiggy (code)
  A->>T: preview_order
  T->>T: Check diet, allergens, opening, area
  T-->>A: confirmation_id, tied to this exact order
  A->>U: Shows the order
  U->>A: Yes
  A->>T: place_order(confirmation_id)
  T->>T: Lock the cart, read everything again, compare fingerprints
  alt Above ₹2,000 or the user's budget
    T-->>A: Refused, with an extra_confirmation_id
    A->>U: Asks again
    U->>A: Yes
    A->>T: place_order with both ids
  end
  T-->>A: Order placed
```

**Why the confirmation id lives in code.** A prompt saying "always ask first" is a request that a model can forget or
be talked out of. Here an order cannot exist without a confirmation, and a confirmation:

- belongs to one user, works once and expires after 10 minutes;
- holds a SHA-256 fingerprint of the cart, prices, address, diet and allergens, so any change makes it useless;
- is checked in the same transaction that creates the order. The database also has a unique constraint on it.

**What this does not prove.** The MCP server cannot see the conversation, so it cannot know that an outside assistant
really asked its user. It guarantees that a preview was made and that exactly this order is placed. In Genie we control
the chat, so we go further: the `yes-gate` (`src/agent/gate.ts`) accepts only a plain yes straight after a preview,
and only if Genie's last question was about placing the order. "Yes, but make it two" is a change, not a yes. A yes to "Want a drink too?" is not a yes to the order. After a plain yes there is nothing left to decide, so code calls `place_order`
and writes the reply, with no AI involved (`src/agent/place-by-code.ts`). The model takes over only if the order cannot be
placed, for example because the preview expired, or if the chat is in a script we have no fixed sentences for.
"Review order" works the same way: code calls `preview_order`. It used to send words to the model, which sometimes only described the cart, so no order could be approved.

**Two kinds of limit.** A limit the user gives for one order ("under 300") is passed as `max_total` and is hard: the preview is refused above it.
The usual budget in the profile and the ₹2,000 line are soft: the order can go through, but only with a second confirmation id. That id does not exist
until a first `place_order` has been refused, so an assistant cannot send both at once. As with the first yes, the server cannot see whether an outside assistant really asked.

## Guardrails

| Risk | What stops it | Where |
|---|---|---|
| Allergen in an order | Checked in search, cart, preview and again when ordering | `src/core/policy.ts` |
| AI loosens the rules | Tool inputs can add allergens or a stricter diet, never remove them. Only the profile page can | `src/services/catalogue.ts`, `cart.ts` |
| Instructions hidden in restaurant text | Descriptions are never sent to a model | `src/mcp/tools.ts` |
| Large or over-budget order | A second confirmation id, issued only after the first attempt, with the exact question to ask the user | `src/services/orders.ts` |
| Assistant says "peanut-free" when the restaurant only lists no peanut | Search, menu and preview results carry a note with the right wording. This guides the assistant and cannot force it | `src/core/policy.ts` |
| Model claims an order it did not place | The app shows the server's result, not the model's sentence | `src/app`, `src/components` |
| Allergy written in an unusual way | Spacing and everyday words are understood ("shell fish", "lactose intolerant"). A word we don't know is kept and matched against dish names | `src/core/policy.ts` |
| Dish from another city | Refused when it is added, and again at preview and order | `src/services/cart.ts`, `orders.ts` |
| AI cancels an order by itself | `cancel_order` works in Genie only if the user asked for it in their last three messages | `src/agent/gate.ts` |
| A value the rules don't understand | Refused by the code, and by the database's own checks | `src/db/schema.ts` |
| Another website uses a visitor's login | The cookie is HttpOnly, Secure and SameSite=Lax, and changes sent from another site are refused | `src/http/api.ts` |
| Faked chat history | The server stores it. The browser sends only the new message | `src/app/api/chat` |

`/trust` runs 12 attacks on the live MCP server. It assumes the AI is already fooled and sends the harmful calls directly.

We remove restaurant descriptions instead of trying to detect injections: a filter can miss one, and a removed field
cannot. The cost is that Genie cannot quote a description.

## How Genie decides to ask or act

The instructions allow one clarifying question, only when the request gives nothing to search with, such as "I'm hungry".
Otherwise Genie searches and suggests. The eval script checks both: vague requests need exactly one question, and clear
requests must reach a preview.

Arithmetic is not left to the model. For "dinner for 4 under 800", `search_restaurants` returns finished carts from an
exact solver (`src/core/solver.ts`). It is dynamic programming over the total rating, and is tested against brute force on 300 random menus.

Genie sees the last 16 messages in full. From before that it gets only the user's own words, so an early "no mushrooms" is not forgotten in a long chat.
"My usual" means the most ordered dishes, not the latest order.

The time is not left to the model either. With `meal: "now"`, code reads the clock in India and sorts dishes that suit the
meal to the top (`src/core/meals.ts`). It only sorts, so it can never be the reason that nothing is found.

## Data model

```mermaid
erDiagram
  users ||--o{ tokens : "logs in with"
  users ||--o| carts : has
  carts ||--o{ cart_items : contains
  restaurants ||--o{ dishes : serves
  dishes ||--o{ cart_items : "is in"
  users ||--o{ confirmations : previews
  confirmations ||--o| orders : "becomes at most one"
  users ||--o{ decisions : "tool calls"
  users ||--o{ chats : has
  chats ||--o{ chat_messages : contains
```

- `carts.version` goes up on every change and is part of the fingerprint.
- `orders.quote` is a frozen copy of what the user agreed to, so later price changes cannot rewrite history.
- `tokens` stores only hashes. `decisions` records every MCP call with its outcome, which feeds the replay page.
- `rate_limits` holds one counter per user, address or day. It stands alone, so it is not in the diagram.
- Demo and test accounts are not deleted afterwards. Expired tokens are deleted at each deployment.
- Order status is calculated from the time of ordering. There is no background job that could fail or fall behind.

## What we cache, and what we don't

| | Cached? | Why |
|---|---|---|
| Speech | Yes, for everyone, by exact sentence and voice (`src/services/voice.ts`) | The same words always sound the same. A repeat is free, faster and does not count towards the limits |
| Genie's instructions and tools | Yes, at the model provider | They repeat in every step, and cached text costs a tenth |
| Genie's answers | No | They depend on the user's diet, allergies, budget and cart, and on what is open. An old answer could be wrong for the next person |

**Limits.** Each user can send 40 messages in 10 minutes. In a day, one address can send 150 and everyone together 400.
60 messages per address and 150 in total can use a paid model each day. After that Genie goes on with a free model
instead of stopping. That model is weaker, but the safety rules are in code, so they are the same.

## Loading

The welcome page is in the HTML, so visitors and search engines see it without waiting for JavaScript. The chat code loads
after it. Hindi letters load only when a page shows them. Together this cut the first load from 574 KB to about 254 KB.

## Trade-offs

| Choice | Why | Cost |
|---|---|---|
| One Next.js app | One deployment and one set of types for web, API, MCP and agent | Parts cannot be scaled separately |
| App and database both in Singapore (`vercel.json`) | One tool call makes several database queries, so they must be close together | Further from users outside Asia |
| Stateless MCP | Any server instance can answer any request, which suits Vercel | The server cannot push messages to clients |
| Genie calls `/mcp` over HTTP | It proves the tools are enough for any assistant | A little slower than calling functions |
| Live tracking by server-sent events that check every 2 seconds | Works on serverless, and browsers reconnect by themselves | Up to 2 seconds late, with one open request per viewer |
| Rate limits in Postgres | Works across server instances with nothing extra to run | One more query on limited routes |
| Claude Haiku 5.5 through OpenRouter, with Gemini and then a free model as backups | About $0.002 per conversation, and one key reaches both | Prompts pass through a third party. The free model is slower and may be busy. Limits per user, address and day protect the credit |
| Voice from Sarvam, with the browser as backup | Natural Indian speech, and it still talks if the credit runs out | Replies are sent to Sarvam as text. Limits per user, address and day protect the credit |
| One restaurant per cart | How food delivery works | A mixed craving needs two orders |
| Embedded Postgres for development and tests | Nothing to install, real SQL in every test | It runs one query at a time, so races are tested on Neon with `npm run check:race` |

## Known limits

- Allergens come from the restaurants' own data. We say "none listed", never "allergen-free".
- Outside assistants connect with a copied token. OAuth would be the next step. A user can revoke all of their tokens at once, but not a single one.
- Website and assistant tokens open the same routes, because Genie calls `/mcp` with the visitor's own login. Only a website login can create or revoke tokens.
- Dish search needs English letters. In other scripts, Genie translates first, and the server says so if it did not.
- The yes-gate knows English, Hinglish and Hindi. In other languages, the buttons under the preview work.
- Distances are straight lines and orders are simulated.
