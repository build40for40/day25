export interface JudgesEnv {
  ANTHROPIC_API_KEY?: string;
  TYPESAFE_API_KEY?: string;
}

export class MissingKeyError extends Error {
  constructor(readonly key: keyof JudgesEnv) {
    super(`${key} isn't set`);
    this.name = 'MissingKeyError';
  }
}
