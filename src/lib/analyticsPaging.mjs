/**
 * Page through a PostgREST query with Range requests so a project-level
 * max-rows cap (Supabase default 1000) cannot silently truncate a
 * `.limit(10001)` fetch. `makeQuery(from, to)` must return a fresh query
 * builder with `.range(from, to)` applied last. Stops once more than
 * `maxRows` rows are held (the caller uses that as its truncation flag)
 * or a short page proves the result is complete.
 */
export async function fetchPagedRows(makeQuery, { maxRows = 10000, pageSize = 1000 } = {}) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const to = Math.min(from + pageSize - 1, maxRows);
    const { data, error } = await makeQuery(from, to);
    if (error) return { data: null, error };
    const page = data || [];
    rows.push(...page);
    if (page.length < to - from + 1 || rows.length > maxRows) break;
  }
  return { data: rows, error: null };
}
