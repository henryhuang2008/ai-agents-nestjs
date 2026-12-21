export async function fetchJson<T>(
  url: URL | string,
  request: typeof fetch = fetch,
): Promise<T> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let response: Response;
    try {
      response = await request(url, { signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 1_000));
      continue;
    }
    if (response.ok) {
      return response.json() as Promise<T>;
    }
    if (attempt === 3 || (response.status !== 429 && response.status < 500)) {
      throw new Error(`Source request failed with HTTP ${response.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, response.status === 429 ? 6_000 : attempt * 1_000));
  }
  throw new Error("Source request failed");
}
