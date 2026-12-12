type Page<T> = { data: T[] | null; error: unknown; count?: number | null };

// Supply a fresh query with a stable, unique ordering for each inclusive range.
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>) {
  const rows: T[] = [];
  const size = 1000;
  let total: number | undefined;
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + size - 1);
    if (error) throw error;
    if (!data) throw new Error("Missing query results");
    // With an exact count, even a smaller server page limit is safe.
    if (count != null) total ??= count;
    rows.push(...data);
    if (total === undefined ? data.length < size : rows.length === total) {
      return { data: rows, error: null };
    }
    if (!data.length || (total !== undefined && (count !== total || rows.length > total))) {
      throw new Error("Incomplete or changed query results");
    }
  }
}
