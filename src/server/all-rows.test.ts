import { expect, it } from "vitest";
import { allRows } from "./all-rows";

it("continues from the actual page length when the server caps results", async () => {
  const rows = [1, 2, 3, 4, 5];
  const result = await allRows(async (from) => ({
    data: rows.slice(from, from + 2), count: rows.length, error: null,
  }));
  expect(result.data).toEqual(rows);
});

it("rejects partial results if a page fails or the count changes", async () => {
  await expect(allRows(async (from) => ({
    data: [from], count: from ? 2 : 3, error: null,
  }))).rejects.toThrow("changed");
  await expect(allRows(async (from) => ({
    data: [from], count: 2, error: from ? new Error("page failed") : null,
  }))).rejects.toThrow("page failed");
});
