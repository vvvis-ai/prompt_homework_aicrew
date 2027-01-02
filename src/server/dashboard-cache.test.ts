import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), select: vi.fn(), update: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/supabase", () => ({ getSupabaseAdmin: () => ({
  from: () => {
    const q = {
      select: (columns: string) => { mocks.select(columns); return q; }, eq: () => q, update: (value: unknown) => { mocks.update(value); return q; },
      single: () => mocks.read(), maybeSingle: () => mocks.write(),
    };
    return q;
  },
}) }));
import { dashboardExpiry, dashboardSnapshot } from "./dashboard-cache";

const now = new Date("2026-10-22T12:00:00Z");
const row = { revision: "r1", payload: null, format_version: 2, valid_until: null, built_at: now.toISOString() };
let sequence = 0;
const load = vi.fn(async () => ({ value: { count: 7 }, validUntil: dashboardExpiry(now) }));
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now); vi.resetAllMocks();
  row.revision = `r${++sequence}`;
  load.mockImplementation(async () => ({ value: { count: 7 }, validUntil: dashboardExpiry(now) }));
  mocks.read.mockResolvedValue({ data: { ...row }, error: null });
  mocks.write.mockResolvedValue({ data: { revision: "r1" }, error: null });
});
afterEach(async () => {
  mocks.read.mockResolvedValue({ data: { ...row, payload: null, valid_until: null }, error: null });
  mocks.write.mockRejectedValue(new Error("reset"));
  await dashboardSnapshot(load);
  vi.useRealTimers();
});

describe("snapshot consistency and failure recovery", () => {
  it("compresses large statistics and restores them on a cold read", async () => {
    const value = { entries: Array.from({ length: 1016 }, (_, id) => ({ id, date: "2026-12-31", status: "완료" })) };
    await dashboardSnapshot(async () => ({ value, validUntil: dashboardExpiry(now) }));
    const stored = mocks.update.mock.calls[0][0];
    expect(JSON.stringify(stored.payload).length).toBeLessThan(JSON.stringify(value).length / 4);
    mocks.read.mockResolvedValue({ data: { ...row, ...stored, revision: "cold" }, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual(value);
    expect(load).not.toHaveBeenCalled();
  });
  it("does not fan out to source tables on a quota block", async () => {
    mocks.read.mockResolvedValueOnce({ status: 402, error: { message: "blocked" }, data: null });
    await expect(dashboardSnapshot(load)).rejects.toThrow("quota exceeded");
    expect(load).not.toHaveBeenCalled();
  });
  it("reuses a matching, unexpired snapshot", async () => {
    mocks.read.mockResolvedValue({ data: { ...row, payload: { count: 4 }, valid_until: dashboardExpiry(now) }, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 4 });
    expect(load).not.toHaveBeenCalled();
  });
  it("downloads only metadata for warm reads, not the large payload", async () => {
    const full = { ...row, payload: { count: 4, fixture: "x".repeat(472591) }, valid_until: dashboardExpiry(now) };
    const metadata = { revision: full.revision, format_version: full.format_version, valid_until: full.valid_until, built_at: full.built_at };
    const bytes: number[] = [];
    mocks.read.mockImplementation(async () => {
      const selected = mocks.select.mock.lastCall?.[0] as string;
      const data = selected.includes("payload") ? full : metadata;
      bytes.push(Buffer.byteLength(JSON.stringify(data)));
      return { data, error: null };
    });
    expect((await dashboardSnapshot(load)).value).toEqual(full.payload);
    for (let i = 0; i < 10; i++) expect((await dashboardSnapshot(load)).value).toEqual(full.payload);
    expect(mocks.select.mock.calls.slice(1)).toEqual(Array.from({ length: 10 }, () => ["revision,valid_until,format_version,built_at"]));
    expect(bytes.slice(1).every(size => size < 200)).toBe(true);
    expect(bytes[0]).toBeGreaterThan(472591);
    expect(load).not.toHaveBeenCalled();
  });
  it("fetches a new snapshot after metadata revision changes", async () => {
    const full = { ...row, payload: { count: 4 }, valid_until: dashboardExpiry(now) };
    mocks.read.mockResolvedValueOnce({ data: full, error: null });
    await dashboardSnapshot(load);
    const replacement = { ...full, revision: "new-revision", payload: { count: 9 } };
    mocks.read.mockResolvedValueOnce({ data: { ...replacement, payload: undefined }, error: null });
    mocks.read.mockResolvedValueOnce({ data: replacement, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 9 });
    expect(load).not.toHaveBeenCalled();
  });
  it("does not reuse the payload if a new build has the same revision", async () => {
    const full = { ...row, payload: { count: 4 }, valid_until: dashboardExpiry(now) };
    mocks.read.mockResolvedValueOnce({ data: full, error: null });
    await dashboardSnapshot(load);
    const replacement = { ...full, built_at: new Date(now.getTime() + 1).toISOString(), payload: { count: 9 } };
    mocks.read.mockResolvedValueOnce({ data: { ...replacement, payload: undefined }, error: null });
    mocks.read.mockResolvedValueOnce({ data: replacement, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 9 });
  });
  it("does not serve warm stale data when metadata is unavailable", async () => {
    mocks.read.mockResolvedValueOnce({ data: { ...row, payload: { count: 4 }, valid_until: dashboardExpiry(now) }, error: null });
    await dashboardSnapshot(load);
    mocks.read.mockRejectedValueOnce(new Error("metadata unavailable"));
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("checks the deadline again after the metadata response arrives", async () => {
    const at = new Date("2026-10-22T14:00:59.999Z");
    vi.setSystemTime(at);
    const full = { ...row, payload: { count: 4 }, valid_until: dashboardExpiry(at) };
    mocks.read.mockResolvedValueOnce({ data: full, error: null });
    await dashboardSnapshot(load);
    mocks.read.mockImplementationOnce(async () => {
      vi.setSystemTime(new Date("2026-10-22T14:01:00Z"));
      return { data: { ...full, payload: undefined }, error: null };
    });
    mocks.read.mockResolvedValueOnce({ data: full, error: null });
    load.mockImplementationOnce(async () => ({ value: { count: 7 }, validUntil: dashboardExpiry(new Date()) }));
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
  });
  it("rebuilds an older snapshot format after deployment", async () => {
    mocks.read.mockResolvedValue({ data: { ...row, format_version: 0, payload: { count: 4 }, valid_until: dashboardExpiry(now) }, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("discards a build when a concurrent mutation changes the revision", async () => {
    mocks.write.mockResolvedValueOnce({ data: null, error: null });
    load.mockResolvedValueOnce({ value: { count: 3 }, validUntil: dashboardExpiry(now) });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("bounds retries under continuous mutations", async () => {
    mocks.write.mockResolvedValue({ data: null, error: null });
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
    expect(load).toHaveBeenCalledTimes(3);
    expect(mocks.write).toHaveBeenCalledTimes(2);
  });
  it.each(["read", "write"] as const)("keeps the feed working when cache %s fails", async (operation) => {
    mocks[operation].mockRejectedValue(new Error("cache unavailable"));
    expect((await dashboardSnapshot(load)).value).toEqual({ count: 7 });
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("does not mask errors from the source database", async () => {
    await expect(dashboardSnapshot(async () => { throw new Error("source unavailable"); })).rejects.toThrow("source unavailable");
  });
});

describe("time boundaries", () => {
  it.each([
    ["2026-10-22T14:00:59.999Z", "2026-10-22T14:01:00.000Z"],
    ["2026-10-22T14:01:00.000Z", "2026-10-22T15:00:00.000Z"],
    ["2026-10-22T14:59:59.999Z", "2026-10-22T15:00:00.000Z"],
    ["2026-10-22T15:00:00.000Z", "2026-10-23T14:01:00.000Z"],
  ])("expires at the next cutoff or KST midnight: %s", (at, expected) => {
    expect(dashboardExpiry(new Date(at))).toBe(expected);
  });
  it("also expires when a future-dated submission becomes visible", () => {
    expect(dashboardExpiry(now, ["2026-10-22T11:00:00Z", "2026-10-22T12:01:00Z"]))
      .toBe("2026-10-22T12:01:00.000Z");
  });
});
