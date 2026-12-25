/** A rule said no. `code` is stable for programs; `message` is written for people. */
export class RuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 422,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "RuleError";
  }

  toJSON() {
    return { code: this.code, message: this.message, ...this.details };
  }
}
