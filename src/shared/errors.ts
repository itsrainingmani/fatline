export class FatlineError extends Error {
  constructor(message: string, readonly code = "FATLINE_ERROR") {
    super(message);
    this.name = "FatlineError";
  }
}

export function isFatlineError(error: unknown): error is FatlineError {
  return error instanceof FatlineError;
}
