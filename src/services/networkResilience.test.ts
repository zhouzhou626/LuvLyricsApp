import {
  fetchWithResilience,
  getBackoffDelayMs,
  ProviderFetchError,
} from './networkResilience';

type TestFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const jsonResponse = (status: number, statusText = 'OK'): Response => {
  return new Response('{}', { status, statusText });
};

describe('networkResilience', () => {
  it('returns a successful response without retrying', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockResolvedValue(jsonResponse(200));
    const sleep = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    const response = await fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 100,
      retries: 2,
      fetchImpl,
      sleep,
    });

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries retryable HTTP statuses before returning success', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockResolvedValueOnce(jsonResponse(429, 'Too Many Requests'))
      .mockResolvedValueOnce(jsonResponse(200));
    const sleep = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    const response = await fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 100,
      retries: 1,
      baseDelayMs: 25,
      jitterRatio: 0,
      fetchImpl,
      sleep,
    });

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(25);
  });

  it('does not retry non-transient HTTP statuses', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockResolvedValue(jsonResponse(404, 'Not Found'));

    const response = await fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 100,
      retries: 2,
      fetchImpl,
    });

    expect(response.status).toBe(404);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries network-like failures', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(jsonResponse(200));
    const sleep = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    const response = await fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 100,
      retries: 1,
      baseDelayMs: 10,
      jitterRatio: 0,
      fetchImpl,
      sleep,
    });

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(10);
  });

  it('throws a normalized provider error after retry cap is exhausted', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockResolvedValue(jsonResponse(503, 'Service Unavailable'));
    const sleep = jest.fn<Promise<void>, [number]>().mockResolvedValue(undefined);

    await expect(fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      operation: 'search',
      timeoutMs: 100,
      retries: 1,
      jitterRatio: 0,
      fetchImpl,
      sleep,
    })).rejects.toMatchObject({
      kind: 'server',
      provider: 'TestProvider',
      operation: 'search',
      status: 503,
      transient: true,
      attempt: 2,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('normalizes request timeouts', async () => {
    const fetchImpl = jest.fn<ReturnType<TestFetch>, Parameters<TestFetch>>()
      .mockImplementation(() => new Promise<Response>(() => undefined));

    await expect(fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 1,
      retries: 0,
      fetchImpl,
    })).rejects.toBeInstanceOf(ProviderFetchError);

    await expect(fetchWithResilience('https://example.com', undefined, {
      provider: 'TestProvider',
      timeoutMs: 1,
      retries: 0,
      fetchImpl,
    })).rejects.toMatchObject({
      kind: 'timeout',
      transient: true,
      attempt: 1,
    });
  });

  it('computes bounded deterministic backoff when jitter is disabled', () => {
    expect(getBackoffDelayMs(0, {
      baseDelayMs: 100,
      maxDelayMs: 250,
      jitterRatio: 0,
      random: () => 0.5,
    })).toBe(100);

    expect(getBackoffDelayMs(3, {
      baseDelayMs: 100,
      maxDelayMs: 250,
      jitterRatio: 0,
      random: () => 0.5,
    })).toBe(250);
  });
});
