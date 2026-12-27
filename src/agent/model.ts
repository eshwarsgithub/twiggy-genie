import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { RuleError } from "@/core/errors";

/** Tries each model in order. After switching it stays on the backup, so one reply uses one model's format. */
export function withFallback(models: [LanguageModelV4, ...LanguageModelV4[]]): LanguageModelV4 {
  let current = 0;
  async function attempt<T>(run: (model: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    for (;;) {
      try {
        return await run(models[current]!);
      } catch (error) {
        const aborted = error instanceof Error && error.name === "AbortError";
        if (aborted || current === models.length - 1) throw error;
        console.warn(`${models[current]!.modelId} failed, switching to the backup model.`);
        current += 1;
      }
    }
  }
  const [first] = models;
  return {
    specificationVersion: first.specificationVersion,
    provider: first.provider,
    get modelId() { return models[current]!.modelId; },
    supportedUrls: {},
    doGenerate: (options) => attempt((m) => m.doGenerate(options)),
    doStream: (options) => attempt((m) => m.doStream(options)),
  };
}

/** One OpenRouter key reaches all three, so a problem at one provider does not stop Genie. The last one is free. */
const OPENROUTER_MODELS = "anthropic/claude-haiku-5.5,google/gemini-3.5-flash-lite,nvidia/nemotron-3.5-super-vl:free";

/** With freeOnly, the models that use up credit are left out. */
export function genieModel({ freeOnly = false } = {}): LanguageModelV4 {
  const { OPENROUTER_API_KEY, OPENROUTER_MODEL, GEMINI_API_KEY, GROQ_API_KEY, GEMINI_MODEL, GROQ_MODEL } = process.env;
  const models: LanguageModelV4[] = [];
  if (OPENROUTER_API_KEY) {
    const openrouter = createOpenRouter({ apiKey: OPENROUTER_API_KEY, compatibility: "strict" });
    const ids = (OPENROUTER_MODEL || OPENROUTER_MODELS).split(",").map((id) => id.trim());
    for (const id of ids.filter((i) => !freeOnly || i.endsWith(":free"))) models.push(openrouter.chat(id, { usage: { include: true },
      // Each step repeats the instructions and tools. Claude reads repeated text from its cache at a tenth of the price.
      ...(id.includes("anthropic/") && { cache_control: { type: "ephemeral" as const } }) }));
  }
  if (GEMINI_API_KEY) models.push(createGoogle({ apiKey: GEMINI_API_KEY })(GEMINI_MODEL || "gemini-flash-latest"));
  if (GROQ_API_KEY) models.push(createGroq({ apiKey: GROQ_API_KEY })(GROQ_MODEL || "openai/gpt-oss-120b"));
  const [first, ...rest] = models;
  if (!first && OPENROUTER_API_KEY) throw new RuleError("RATE_LIMITED", "Genie has answered a lot of messages today. Please try again tomorrow.", 429);
  if (!first) {
    throw new RuleError("GENIE_NOT_CONFIGURED", "Genie needs an OPENROUTER_API_KEY, GEMINI_API_KEY or GROQ_API_KEY to be set.", 503);
  }
  return withFallback([first, ...rest]);
}
