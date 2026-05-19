type SleepFn = (ms: number) => Promise<void>;
type RandomFn = () => number;
type FetchFn = typeof fetch;

export type ProviderFetchErrorKind =
  | 'timeout'
  | 'rate_limit'
  | 'server'
  | 'network'
  | 'http'
  | 'unknown';

export interface ProviderFetchPolicy {
  provider: string;
  operation?: string;
  timeoutMs?: number;
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  retryStatuses?: number[];
  fetchImpl?: FetchFn;
  sleep?: SleepFn;
  random?: RandomFn;
}

interface ResolvedProviderFetchPolicy {
  provider: string;
  operation?: string;
  timeoutMs: number;
  retries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
  retryStatuses: number[];
  fetchImpl: FetchFn;
  sleep: SleepFn;
  random: RandomFn;
}

export class ProviderFetchError extends Error {
  readonly kind: ProviderFetchErrorKind;
  readonly provider: string;
  readonly operation?: string;
  readonly status?: number;
  readonly statusText?: string;
  readonly transient: boolean;
  readonly attempt: number;
  readonly originalError?: unknown;

  constructor(
    message: string,
    details: {
      kind: ProviderFetchErrorKind;
      provider: string;
      operation?: string;
      status?: number;
      statusText?: string;
      transient: boolean;
      attempt: number;
      originalError?: unknown;
    }
  ) {
    super(message);
    this.name = 'ProviderFetchError';
    this.kind = details.kind;
    this.provider = details.provider;
    this.operation = details.operation;
    this.status = details.status;
    this.statusText = details.statusText;
    this.transient = details.transient;
    this.attempt = details.attempt;
    this.originalError = details.originalError;
  }
}

const DEFAULT_RETRY_STATUSES = [408, 429, 500, 502, 503, 504];

const defaultSleep: SleepFn = ms => new Promise(resolve => setTimeout(resolve, ms));

const resolvePolicy = (policy: ProviderFetchPolicy): ResolvedProviderFetchPolicy => ({
  provider: policy.provider,
  operation: policy.operation,
  timeoutMs: policy.timeoutMs ?? 10000,
  retries: policy.retries ?? 1,
  baseDelayMs: policy.baseDelayMs ?? 300,
  maxDelayMs: policy.maxDelayMs ?? 2500,
  jitterRatio: policy.jitterRatio ?? 0.2,
  retryStatuses: policy.retryStatuses ?? DEFAULT_RETRY_STATUSES,
  fetchImpl: policy.fetchImpl ?? fetch,
  sleep: policy.sleep ?? defaultSleep,
  random: policy.random ?? Math.random,
});

const labelFor = (policy: Pick<ResolvedProviderFetchPolicy, 'provider' | 'operation'>): string => {
  return policy.operation ? `${policy.provider} ${policy.operation}` : policy.provider;
};

const statusKind = (status: number): ProviderFetchErrorKind => {
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  return 'http';
};

const isRetryableStatus = (
  status: number,
  retryStatuses: readonly number[]
): boolean => retryStatuses.includes(status);

const isAbortLikeError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || /abort/i.test(error.message);
};

const isNetworkLikeError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'TypeError' ||
    /network|failed to fetch|network request failed/i.test(error.message)
  );
};

export const getBackoffDelayMs = (
  retryAttempt: number,
  policy: Pick<ResolvedProviderFetchPolicy, 'baseDelayMs' | 'maxDelayMs' | 'jitterRatio' | 'random'>
): number => {
  const exponentialDelay = Math.min(
    policy.maxDelayMs,
    policy.baseDelayMs * 2 ** retryAttempt
  );

  if (policy.jitterRatio <= 0) {
    return exponentialDelay;
  }

  const jitterWindow = exponentialDelay * policy.jitterRatio;
  const minDelay = exponentialDelay - jitterWindow;
  const maxDelay = exponentialDelay + jitterWindow;

  return Math.round(minDelay + (maxDelay - minDelay) * policy.random());
};

const responseToError = (
  response: Response,
  policy: ResolvedProviderFetchPolicy,
  attempt: number
): ProviderFetchError => {
  const kind = statusKind(response.status);
  return new ProviderFetchError(
    `${labelFor(policy)} failed with HTTP ${response.status} ${response.statusText}`.trim(),
    {
      kind,
      provider: policy.provider,
      operation: policy.operation,
      status: response.status,
      statusText: response.statusText,
      transient: kind === 'rate_limit' || kind === 'server',
      attempt,
    }
  );
};

const normalizeError = (
  error: unknown,
  policy: ResolvedProviderFetchPolicy,
  attempt: number
): ProviderFetchError => {
  if (error instanceof ProviderFetchError) {
    return error;
  }

  if (isAbortLikeError(error)) {
    return new ProviderFetchError(
      `${labelFor(policy)} timed out after ${policy.timeoutMs}ms`,
      {
        kind: 'timeout',
        provider: policy.provider,
        operation: policy.operation,
        transient: true,
        attempt,
        originalError: error,
      }
    );
  }

  if (isNetworkLikeError(error)) {
    return new ProviderFetchError(
      `${labelFor(policy)} network request failed`,
      {
        kind: 'network',
        provider: policy.provider,
        operation: policy.operation,
        transient: true,
        attempt,
        originalError: error,
      }
    );
  }

  return new ProviderFetchError(
    error instanceof Error ? error.message : `${labelFor(policy)} request failed`,
    {
      kind: 'unknown',
      provider: policy.provider,
      operation: policy.operation,
      transient: false,
      attempt,
      originalError: error,
    }
  );
};

const fetchWithTimeout = async (
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  policy: ResolvedProviderFetchPolicy,
  attempt: number
): Promise<Response> => {
  const controller = new AbortController();

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new ProviderFetchError(
        `${labelFor(policy)} timed out after ${policy.timeoutMs}ms`,
        {
          kind: 'timeout',
          provider: policy.provider,
          operation: policy.operation,
          transient: true,
          attempt,
        }
      ));
    }, policy.timeoutMs);
  });

  try {
    const requestPromise = policy.fetchImpl(input, {
      ...init,
      signal: controller.signal,
    });

    return await Promise.race([requestPromise, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
};

export const getProviderFetchErrorSummary = (error: unknown): string => {
  if (error instanceof ProviderFetchError) {
    const status = error.status ? ` HTTP ${error.status}` : '';
    return `${error.kind}${status} after attempt ${error.attempt}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Unknown Network Error';
};

export const fetchWithResilience = async (
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  policy: ProviderFetchPolicy
): Promise<Response> => {
  const resolvedPolicy = resolvePolicy(policy);
  let lastError: ProviderFetchError | undefined;

  for (let attempt = 1; attempt <= resolvedPolicy.retries + 1; attempt += 1) {
    try {
      const response = await fetchWithTimeout(input, init, resolvedPolicy, attempt);

      if (!isRetryableStatus(response.status, resolvedPolicy.retryStatuses)) {
        return response;
      }

      lastError = responseToError(response, resolvedPolicy, attempt);

      if (attempt > resolvedPolicy.retries) {
        throw lastError;
      }
    } catch (caughtError) {
      lastError = normalizeError(caughtError, resolvedPolicy, attempt);

      if (!lastError.transient || attempt > resolvedPolicy.retries) {
        throw lastError;
      }
    }

    const retryAttempt = attempt - 1;
    await resolvedPolicy.sleep(getBackoffDelayMs(retryAttempt, resolvedPolicy));
  }

  throw lastError ?? new ProviderFetchError(
    `${labelFor(resolvedPolicy)} request failed`,
    {
      kind: 'unknown',
      provider: resolvedPolicy.provider,
      operation: resolvedPolicy.operation,
      transient: false,
      attempt: resolvedPolicy.retries + 1,
    }
  );
};
