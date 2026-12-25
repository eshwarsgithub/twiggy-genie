import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4 } from "@ai-sdk/provider";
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

export function genieModel(): LanguageModelV4 {
  const { GEMINI_API_KEY, GROQ_API_KEY, GEMINI_MODEL, GROQ_MODEL } = process.env;
  const models: LanguageModelV4[] = [];
  if (GEMINI_API_KEY) models.push(createGoogle({ apiKey: GEMINI_API_KEY })(GEMINI_MODEL || "gemini-flash-latest"));
  if (GROQ_API_KEY) models.push(createGroq({ apiKey: GROQ_API_KEY })(GROQ_MODEL || "openai/gpt-oss-120b"));
  const [first, ...rest] = models;
  if (!first) {
    throw new RuleError("GENIE_NOT_CONFIGURED", "Genie needs a GEMINI_API_KEY or GROQ_API_KEY to be set.", 503);
  }
  return withFallback([first, ...rest]);
}
