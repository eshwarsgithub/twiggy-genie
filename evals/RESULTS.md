# Eval results

Run on 2026-12-26 with anthropic/claude-haiku-5.5.

| Measure | Result |
|---|---|
| Task success | 49 of 50 (98%) |
| Conversations that broke a rule | 1 of 50 (2%) |
| Average tool calls per conversation | 4.1 |
| Time per reply, average | 4.5 s |
| Time per reply, slowest 5% | 7.2 s or more |
| Tokens per conversation | 40932 in, 1228 out |
| Cost per conversation | $0.0047, as charged by OpenRouter |

12 of these requests cannot be met literally by any safe, open restaurant in that city.
They pass if Genie explains this or offers a safe alternative.

## Failures

- **sample-30** "jain food, gluten free": message 2 promises more than the restaurant lists: "This is the top-rated dish on the menu that fits your Jain and gluten-free needs"
