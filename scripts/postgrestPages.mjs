const DEFAULT_PAGE_SIZE = 1000;
const DEFAULT_TIMEOUT_MS = 30_000;

function totalFromContentRange(value) {
  const match = String(value || '').match(/\/\s*(\d+)\s*$/);
  return match ? Number(match[1]) : null;
}

function endFromContentRange(value) {
  const match = String(value || '').match(/^(\d+)-(\d+)\//);
  return match ? Number(match[2]) : null;
}

export async function fetchPostgrestPages(queryUrl, {
  fetchImpl = globalThis.fetch,
  headers = {},
  pageSize = DEFAULT_PAGE_SIZE,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = 2,
  retryDelayMs = 100,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('pageSize must be a positive integer');

  const baseUrl = new URL(queryUrl);
  const rows = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    let response;
    for (let attempt = 0; ; attempt += 1) {
      response = await fetchImpl(baseUrl, {
        headers: {
          ...headers,
          Prefer: 'count=exact',
          Range: `${from}-${to}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status < 500 || response.status > 599 || attempt >= retries) break;
      await response.body?.cancel?.().catch(() => {});
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
      }
    }

    if (response.status === 416) {
      const total = totalFromContentRange(response.headers?.get?.('content-range'));
      if (from > 0 && total !== null && total <= from) return rows;
      throw new Error(`PostgREST range ${from}-${to} failed with HTTP 416`);
    }
    if (!response.ok) {
      throw new Error(`PostgREST request failed with HTTP ${response.status}`);
    }

    const page = await response.json();
    if (!Array.isArray(page)) throw new TypeError('PostgREST response must be an array');
    rows.push(...page);

    const contentRange = response.headers?.get?.('content-range');
    const total = totalFromContentRange(contentRange);
    const end = endFromContentRange(contentRange);
    const nextFrom = (end ?? from + page.length - 1) + 1;
    if (total !== null) {
      if (nextFrom >= total || page.length === 0) return rows;
    } else if (page.length < pageSize) {
      return rows;
    }
    if (nextFrom <= from) return rows;
    from = nextFrom;
  }
}
