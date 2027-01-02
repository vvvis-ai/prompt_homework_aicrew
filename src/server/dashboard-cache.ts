import "server-only";
import { kstDateKey, kstDateRange } from "@/lib/time";
import type { Json } from "@/server/database.types";
import { getSupabaseAdmin } from "@/server/supabase";

// Bump when the stored snapshot's shape or calculation rules change.
const FORMAT_VERSION = 2;
class QuotaExceeded extends Error {}

// Store only the shared index and statistics. gzip keeps cold Worker reads
// small even when the same dates and statuses occur thousands of times.
async function pack(value: unknown): Promise<Json> {
  const json = JSON.stringify(value);
  if (json.length < 4096) return value as Json;
  const stream = new Response(json).body!.pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return { gzip: btoa(binary) };
}

async function unpack(value: Json): Promise<Json> {
  if (!value || typeof value !== "object" || !("gzip" in value) || typeof value.gzip !== "string") return value;
  const bytes = Uint8Array.from(atob(value.gzip), c => c.charCodeAt(0));
  const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

export function dashboardExpiry(now: Date, futureSubmissionTimes: string[] = []): string {
  const today = kstDateKey(now);
  const cutoff = new Date(`${today}T23:01:00+09:00`).getTime();
  let expiry = cutoff > now.getTime() ? cutoff : Date.parse(kstDateRange(today).end);
  for (const time of futureSubmissionTimes) {
    const timestamp = Date.parse(time);
    if (timestamp > now.getTime() && timestamp < expiry) expiry = timestamp;
  }
  return new Date(expiry).toISOString();
}

type Loaded<T> = { value: T; validUntil: string };
type SnapshotMetadata = {
  revision: string;
  format_version: number;
  valid_until: string | null;
  built_at: string | null;
};
type SnapshotRow = SnapshotMetadata & { payload: Json | null };

// At most one snapshot per Worker isolate, never in a public HTTP cache.
// Every reuse requires a fresh database metadata read. No cross-request I/O
// promises, TTL-based guessing, or stale data on a metadata failure.
let localSnapshot: SnapshotRow | undefined;
const METADATA_COLUMNS = "revision,valid_until,format_version,built_at" as const;

function isCurrent(row: SnapshotMetadata, now: Date) {
  return row.format_version === FORMAT_VERSION && row.valid_until !== null &&
    Date.parse(row.valid_until) > now.getTime();
}

function matches(left: SnapshotMetadata, right: SnapshotMetadata) {
  return left.revision === right.revision && left.format_version === right.format_version &&
    left.valid_until === right.valid_until && left.built_at !== null && left.built_at === right.built_at;
}

/** One database snapshot is shared by all Workers and all query filters.
 * A trigger changes the revision in the same transaction as every source edit.
 * Compare-and-swap prevents an in-flight rebuild from publishing stale data.
 */
export async function dashboardSnapshot<T>(load: (now: Date) => Promise<Loaded<T>>) {
  const db = getSupabaseAdmin();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let cached;
    try {
      // Capture the local row before awaiting I/O: another request may update
      // the module variable while the metadata query is in flight.
      const local = localSnapshot;
      if (local && isCurrent(local, new Date())) {
        const metadata = await db.from("dashboard_snapshot")
          .select(METADATA_COLUMNS).eq("id", true).single();
        if (metadata.status === 402) throw new QuotaExceeded("Supabase quota exceeded");
        if (metadata.error) throw metadata.error;
        const now = new Date();
        if (metadata.data && matches(local, metadata.data) && isCurrent(local, now)) {
          console.info("dashboard local snapshot hit");
          return { value: local.payload as unknown as T, now };
        }
      }
      const result = await db.from("dashboard_snapshot")
        .select("revision,payload,valid_until,format_version,built_at").eq("id", true).single();
      if (result.status === 402) throw new QuotaExceeded("Supabase quota exceeded");
      if (result.error) throw result.error;
      cached = result.data;
      if (cached?.payload && isCurrent(cached, new Date())) {
        cached = { ...cached, payload: await unpack(cached.payload) };
      }
    } catch (error) {
      localSnapshot = undefined;
      // A project-wide quota block also affects the source tables.
      if (error instanceof QuotaExceeded) throw error;
      // A cache outage or a rolling schema deployment must not take the feed down.
      console.warn("dashboard cache read unavailable; using fresh data");
      break;
    }
    const now = new Date();
    if (cached?.payload && isCurrent(cached, now)) {
      localSnapshot = cached;
      console.info("dashboard snapshot hit");
      return { value: cached.payload as unknown as T, now };
    }
    localSnapshot = undefined;
    const loaded = await load(now);
    if (Date.parse(loaded.validUntil) <= Date.now()) continue;
    try {
      const result = await db.from("dashboard_snapshot").update({
        payload: await pack(loaded.value),
        format_version: FORMAT_VERSION,
        valid_until: loaded.validUntil,
        built_at: now.toISOString(),
      }).eq("id", true).eq("revision", cached.revision).select("revision").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) continue; // A source changed while we were reading it.
      localSnapshot = { revision: cached.revision, format_version: FORMAT_VERSION,
        valid_until: loaded.validUntil, built_at: now.toISOString(), payload: loaded.value as unknown as Json };
      console.info("dashboard snapshot rebuilt");
    } catch {
      console.warn("dashboard cache write unavailable; using fresh data");
    }
    return { value: loaded.value, now };
  }
  // Bound retries under continuous writes. Never persist this fallback.
  const now = new Date();
  return { value: (await load(now)).value, now };
}
