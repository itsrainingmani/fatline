export const ADJECTIVES = [
  "amber", "brisk", "calm", "clear", "cobalt", "coral", "crisp", "dawn",
  "ember", "fair", "fresh", "gold", "green", "happy", "kind", "lime",
  "lunar", "mint", "nova", "ocean", "olive", "opal", "polar", "quick",
  "quiet", "rapid", "ruby", "silver", "solar", "spry", "tidy", "violet"
];

export const NOUNS = [
  "arch", "bay", "beam", "bird", "brook", "cedar", "cloud", "comet",
  "field", "fjord", "flame", "glade", "harbor", "hill", "isle", "lake",
  "leaf", "meadow", "moon", "path", "pine", "plain", "river", "stone",
  "sun", "trail", "vale", "wave", "wind", "wood", "yard", "zenith"
];

export function clampTtlSeconds(value: unknown, defaultSeconds: number, maxSeconds: number): number {
  const requested = typeof value === "number" ? value : defaultSeconds;
  return Math.min(Math.max(Math.floor(requested), 1), maxSeconds);
}

export function isCode(value: string): boolean {
  return /^[a-z]+-[a-z]+-[a-z0-9]{5}$/.test(value);
}

export function generateCode(getRandomValues: Crypto["getRandomValues"] = crypto.getRandomValues.bind(crypto)): string {
  const adjective = ADJECTIVES[randomIndex(ADJECTIVES.length, getRandomValues)];
  const noun = NOUNS[randomIndex(NOUNS.length, getRandomValues)];
  const suffix = randomBase36(5, getRandomValues);
  return `${adjective}-${noun}-${suffix}`;
}

export interface RateLimitState {
  windowStartedAt: number;
  count: number;
}

export interface RateLimitDecision {
  state: RateLimitState;
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export function applyFixedWindowRateLimit(
  state: RateLimitState | undefined,
  limit: number,
  windowSeconds: number,
  now: number
): RateLimitDecision {
  const windowMillis = windowSeconds * 1000;
  const activeWindow = state && now - state.windowStartedAt < windowMillis;
  const nextState: RateLimitState = activeWindow
    ? { windowStartedAt: state.windowStartedAt, count: state.count + 1 }
    : { windowStartedAt: now, count: 1 };
  const resetAt = nextState.windowStartedAt + windowMillis;

  return {
    state: nextState,
    allowed: nextState.count <= limit,
    remaining: Math.max(limit - nextState.count, 0),
    resetAt,
    retryAfterSeconds: Math.max(Math.ceil((resetAt - now) / 1000), 1)
  };
}

function randomIndex(length: number, getRandomValues: Crypto["getRandomValues"]): number {
  const bytes = new Uint32Array(1);
  getRandomValues(bytes);
  return bytes[0] % length;
}

function randomBase36(length: number, getRandomValues: Crypto["getRandomValues"]): string {
  let value = "";
  while (value.length < length) {
    value += randomIndex(36, getRandomValues).toString(36);
  }
  return value;
}
