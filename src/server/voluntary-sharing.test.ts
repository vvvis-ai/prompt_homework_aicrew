import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, inserted: vi.fn(), reads: vi.fn(), columns: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/password-service", () => ({ hashPassword: async () => "test-hash" }));
vi.mock("@/server/supabase", () => ({
  isDemoMode: () => false,
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      mocks.reads(table);
      let rows = [...(mocks.tables[table] ?? [])];
      let columns: string[] | undefined;
      let update: Record<string, unknown> | undefined;
      const result = () => {
        if (update) rows.forEach((row) => Object.assign(row, structuredClone(update)));
        return { data: columns ? rows.map((row) => Object.fromEntries(columns!.map((key) => [key, row[key]]))) : rows, error: null };
      };
      const query = {
        select: (selection?: string) => { mocks.columns(table, selection); columns = selection?.split(","); return query; }, order: () => query,
        update: (value: Record<string, unknown>) => { update = value; return query; },
        range: (from: number, to: number) => { rows = rows.slice(from, to + 1); return query; },
        eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return query; },
        in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return query; },
        lte: (key: string, value: string) => { rows = rows.filter((row) => String(row[key]) <= value); return query; },
        gte: (key: string, value: string) => { rows = rows.filter((row) => String(row[key]) >= value); return query; },
        maybeSingle: async () => ({ data: result().data[0] ?? null, error: null }),
        single: async () => ({ data: result().data[0] ?? null, error: null }),
        insert: (row: Record<string, unknown>) => {
          mocks.inserted(row);
          const stored = { ...row, id: 999, submitted_at: new Date().toISOString(), is_featured: false };
          mocks.tables[table] = [...(mocks.tables[table] ?? []), stored];
          invalidateSnapshot();
          rows = [stored];
          return query;
        },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return query;
    },
  }),
}));

import { getAppData } from "./app-data";
import { POST } from "@/app/api/submissions/route";
import { calculateParticipantStatuses, calculatePenalty } from "@/lib/business";

let fixtureSequence = 0;

function invalidateSnapshot() {
  const row = mocks.tables.dashboard_snapshot[0];
  row.revision = `${row.revision}x`;
  row.payload = null;
}

const request = (participantId: string) => new Request("http://localhost/api/submissions", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ participantId, url: "https://share.gemini.google/example", password: "test-password" }),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
  mocks.inserted.mockClear();
  mocks.reads.mockClear();
  mocks.tables = {
    dashboard_snapshot: [{ id: true, revision: `initial-${++fixtureSequence}`, payload: null, valid_until: null, format_version: 0 }],
    challenges: [
      { id: 1, name: "2기", is_active: true, start_date: "2026-09-01", end_date: "2026-12-31", penalty_start_date: "2026-09-14" },
      { id: 2, name: "1기", is_active: false, start_date: "2026-01-07", end_date: "2026-06-30" },
      { id: 3, name: "3기", is_active: false, start_date: "2027-01-01", end_date: "2027-06-30" },
    ],
    participants: [
      { id: 10, challenge_id: 1, name: "현재멤버", affiliation: "", joined_at: "2026-09-01", left_at: null, is_active: true },
      { id: 11, challenge_id: 1, name: "비활성멤버", affiliation: "", joined_at: "2026-09-01", left_at: null, is_active: false },
      { id: 20, challenge_id: 2, name: "이전멤버", affiliation: "교육지원과", joined_at: "2026-01-07", left_at: "2026-06-30", is_active: false },
      { id: 30, challenge_id: 3, name: "미래멤버", affiliation: "", joined_at: "2027-01-01", left_at: null, is_active: true },
    ],
    submissions: [],
    penalty_rates: [{ challenge_id: 1, effective_from: "2026-09-01", amount: 2000 }],
  };
});
afterEach(() => vi.useRealTimers());

describe("종료 기수 자율 공유", () => {
  it("다음 기수 전환 전에도 종료 다음날부터 자율 공유만 허용한다", async () => {
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    const data = await getAppData({ participantId: "10" });
    expect(data).toMatchObject({ sharingOnly: true, penaltyNotice: null, todayStatus: "not_enrolled" });
    expect(data.participants.filter(p => p.id === "10")).toHaveLength(1);
    expect(await (await POST(request("10"))).json()).toMatchObject({ sharingOnly: true, onTime: false });
    expect((await POST(request("11"))).status).toBe(403);
  });

  it("HTML 제출도 숙제에 반영하고 피드에는 원문 대신 파일명과 갱신 시각을 전달한다", async () => {
    const body = new FormData();
    body.set("participantId", "10"); body.set("password", "test-password");
    body.set("file", new File(["<html><h1>My homework</h1></html>"], "homework.html"));
    const response = await POST(new Request("http://localhost/api/submissions", { method: "POST", body }));
    expect(response.status).toBe(200);
    mocks.tables.submissions[0].updated_at = "2026-09-15T12:30:00Z";
    const data = await getAppData({ participantId: "10", date: "all" });
    expect(data.todayStatus).toBe("completed");
    expect(data.feed[0]).toMatchObject({ htmlFileName: "homework.html", url: "/submissions/999", htmlUpdatedAt: "2026-09-15T12:30:00Z" });
    expect(JSON.stringify(data)).not.toContain("<html>");
    expect(JSON.stringify(data)).not.toContain("html_content");
    expect(data.personalRecords).toHaveLength(1);
  });

  it("1기 이름 선택을 유지하고 숙제·차감·미제출 알림 대상에서 제외한다", async () => {
    const data = await getAppData({ participantId: "20" });
    expect(data.participantGroups[1].members[0].selectable).toBe(true);
    expect(data.selectedParticipant).toMatchObject({ id: "20", name: "이전멤버" });
    expect(data).toMatchObject({ sharingOnly: true, penaltyNotice: null, todayStatus: "not_enrolled" });
    expect(data.summary).toMatchObject({ missedDays: 0, completedDays: 0, completionRate: null });
    expect(data.habit.recentMisses).toBe(0);
    expect(data.progress?.personal.completionRate).toBeNull();
    expect(data.calendar.every((day) => ["not_enrolled", "future"].includes(day.status))).toBe(true);
  });

  it("1기 명의로 저장하고 양쪽 회원의 피드에 표시하되 2기 집계를 늘리지 않는다", async () => {
    const before = await getAppData({ participantId: "10", date: "all" });
    const response = await POST(request("20"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sharingOnly: true, onTime: false });
    expect(mocks.inserted).toHaveBeenCalledWith(expect.objectContaining({ challenge_id: 2, participant_id: 20 }));
    const alumni = await getAppData({ participantId: "20", date: "all" });
    const active = await getAppData({ participantId: "10", date: "all" });
    expect(alumni.feed[0]).toMatchObject({ participantId: "20", participantName: "이전멤버" });
    expect(active.feed).toEqual(alumni.feed);
    expect(alumni.personalRecords).toHaveLength(1);
    expect(active.personalRecords).toHaveLength(0);
    expect(alumni.summary.totalLinks).toBe(1);
    expect(alumni.calendar.find((day) => day.date === "2026-09-15")?.submissions).toHaveLength(1);
    expect(active.crewGrowth).toEqual(before.crewGrowth);
    expect(active.progress?.crew).toEqual(before.progress?.crew);
    expect(active.progress?.activity).toEqual(before.progress?.activity);
    expect(alumni.progress?.activity).toEqual(active.progress?.activity);
    expect(alumni.progress?.personal.totalLinks).toBe(1);
    expect(active.sharingOnly).toBe(false);
    expect(active.todayStatus).toBe("pending");
    expect(active.penaltyNotice?.dailyAmount).toBe(2000);
  });

  it("1기는 23시 마감 후에도 자율 공유가 가능하다", async () => {
    vi.setSystemTime(new Date("2026-09-15T14:30:00Z"));
    expect((await POST(request("20"))).status).toBe(200);
  });

  it.each(["11", "30", "999"])("현재 비활성·미래 기수·없는 회원의 등록은 허용하지 않는다: %s", async (id) => {
    expect((await POST(request(id))).status).toBe(403);
    expect(mocks.inserted).not.toHaveBeenCalled();
  });

  it("2기는 정상 숙제로 등록된다", async () => {
    const response = await POST(request("10"));
    expect(await response.json()).toMatchObject({ sharingOnly: false, onTime: true });
    expect(mocks.inserted).toHaveBeenCalledWith(expect.objectContaining({ challenge_id: 1, participant_id: 10 }));
    expect((await getAppData({ participantId: "10" })).todayStatus).toBe("completed");
  });

  it("종료일 이후 공유 여부로 기존 정산액이나 새 차감액이 생기지 않는다", () => {
    const input = {
      now: new Date(), joinedAt: "2026-01-07", leftAt: null,
      challengeStart: "2026-01-07", challengeEnd: "2026-06-30",
      excludedDates: new Set<string>(), exemptionDates: new Set<string>(), submittedAt: [] as string[],
    };
    const before = calculateParticipantStatuses(input);
    const after = calculateParticipantStatuses({ ...input, submittedAt: [new Date().toISOString()] });
    expect(after).toEqual(before);
    expect(calculatePenalty(after, [{ effectiveFrom: "2026-01-07", amount: 0 }])).toBe(0);
    expect(calculateParticipantStatuses({ ...input, from: "2026-09-01" })).toEqual([]);
  });
});

describe("참가자 홈의 전체 기간 진행 현황", () => {
  it("운영 제외일과 늦은 제출은 활동 합계에서 제외하고 피드는 유지한다", async () => {
    mocks.tables.excluded_dates = [{ challenge_id: 1, excluded_date: "2026-09-14" }];
    mocks.tables.submissions = [
      { id: 1, challenge_id: 1, participant_id: 10, submitted_at: "2026-09-14T03:00:00Z", title: null, description: null, url: "https://example.com/share/1", is_featured: false },
      { id: 2, challenge_id: 1, participant_id: 10, submitted_at: "2026-09-13T14:01:00Z", title: null, description: null, url: "https://example.com/share/2", is_featured: false },
    ];
    await POST(request("10"));
    const data = await getAppData({ participantId: "10", date: "all" });
    expect(data.feed).toHaveLength(3);
    expect(data.progress?.crew).toMatchObject({ totalLinks: 1, activeDays: 1 });
    expect(data.crewGrowth).toMatchObject({ totalLinks: 1, completionRate: data.progress?.crew.completionRate });
    expect(data.progress?.activity.filter((day) => day.count > 0)).toEqual([{ date: "2026-09-15", count: 1, participantCount: 1 }]);
  });

  it("조회 월과 피드 필터를 바꿔도 누적 현황은 유지된다", async () => {
    await POST(request("10"));
    const current = await getAppData({ participantId: "10" });
    const previous = await getAppData({ participantId: "10", month: "2026-08", search: "없는 제목", featuredOnly: true });
    expect(previous.progress).toEqual(current.progress);
    expect(previous.crewGrowth).toEqual(current.crewGrowth);
    expect(current.crewGrowth).toMatchObject({
      totalLinks: current.progress?.crew.totalLinks,
      completionRate: current.progress?.crew.completionRate,
      completedDays: current.progress?.crew.completedDays,
      decidedDays: current.progress?.crew.decidedDays,
    });
    expect(current.progress?.personal).toMatchObject({ totalLinks: 1, completedDays: 1, completionRate: 50 });
    expect(previous.summary.totalLinks).toBe(0);
  });

  it("오늘의 대기는 마감 후 미제출로 바뀌며 완료 인원은 유지한다", async () => {
    await POST(request("10"));
    const before = await getAppData({ participantId: "10" });
    expect(before.progress?.crew.today).toEqual({ completed: 1, pending: 1, missed: 0, exempt: 0, target: 2 });
    vi.setSystemTime(new Date("2026-09-15T14:01:00Z"));
    const after = await getAppData({ participantId: "10" });
    expect(after.progress?.crew.today).toEqual({ completed: 1, pending: 0, missed: 1, exempt: 0, target: 2 });
  });

  it.each(["2026-08-31T12:00:00Z", "2026-09-13T12:00:00Z", "2027-01-01T12:00:00Z"])("시작 전·주말·종료 후에는 오늘 대기 인원을 만들지 않는다: %s", async (now) => {
    vi.setSystemTime(new Date(now));
    const data = await getAppData({ participantId: "10" });
    expect(data.progress?.crew.today).toEqual({ completed: 0, pending: 0, missed: 0, exempt: 0, target: 0 });
  });

  it("1,000개를 넘는 제출도 모두 집계하고 날짜별 크루 합계만 반환한다", async () => {
    mocks.tables.submissions = Array.from({ length: 1001 }, (_, index) => ({
      id: index + 1, challenge_id: 1, participant_id: index === 1000 ? 10 : 11,
      title: null, description: null, url: `https://example.com/share/${index}`,
      submitted_at: "2026-09-14T03:00:00Z", is_featured: false,
    }));
    const data = await getAppData({ participantId: "10" });
    expect(data.progress?.crew.totalLinks).toBe(1001);
    expect(data.progress?.personal.totalLinks).toBe(1);
    expect(data.progress?.activity.find((day) => day.date === "2026-09-14")).toEqual({ date: "2026-09-14", count: 1001, participantCount: 2 });
    expect(data.progress?.activity.every((day) => Object.keys(day).sort().join(",") === "count,date,participantCount")).toBe(true);
  });

  it("선택 전에는 크루 진행 현황을, 활성 챌린지가 없을 때는 null을 반환한다", async () => {
    const beforeSelection = await getAppData({});
    expect(beforeSelection.progress?.crew.today).toEqual({ completed: 0, pending: 2, missed: 0, exempt: 0, target: 2 });
    expect(beforeSelection.progress?.personal).toMatchObject({ completedDays: 0, totalLinks: 0, activeDays: 0 });
    mocks.tables.challenges = [];
    invalidateSnapshot();
    expect((await getAppData({ participantId: "10" })).progress).toBeNull();
  });
});

describe("공통 스냅샷 재사용", () => {
  it("참가자·월·피드 필터를 바꿔도 원본 조회와 공동 집계를 반복하지 않는다", async () => {
    await POST(request("10"));
    const first = await getAppData({ participantId: "10", date: "all" });
    mocks.reads.mockClear();
    const dateConversion = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    try {
      for (const query of [{ participantId: "20" }, { month: "2026-08" }, { featuredOnly: true, search: "AI" }]) {
        const next = await getAppData(query);
        expect(next.progress?.crew).toEqual(first.progress?.crew);
        expect(next.progress?.activity).toEqual(first.progress?.activity);
      }
      expect(mocks.reads.mock.calls).toEqual(Array.from({ length: 3 }, () => ["dashboard_snapshot"]));
      expect(dateConversion.mock.calls.length).toBeLessThan(20);
    } finally { dateConversion.mockRestore(); }
    const payload = JSON.stringify(mocks.tables.dashboard_snapshot[0].payload);
    expect(payload).not.toContain("edit_password_hash");
    expect(payload).not.toContain("html_content");
  });

  it("캐시가 있어도 새 제출·수정·삭제를 다음 조회에 반영한다", async () => {
    expect((await getAppData({ participantId: "10" })).todayStatus).toBe("pending");
    await POST(request("10"));
    expect((await getAppData({ participantId: "10" })).todayStatus).toBe("completed");
    mocks.tables.submissions[0].title = "수정한 제목";
    invalidateSnapshot();
    expect((await getAppData({})).feed[0].title).toBe("수정한 제목");
    mocks.tables.submissions = [];
    invalidateSnapshot();
    const after = await getAppData({ participantId: "10" });
    expect(after.todayStatus).toBe("pending");
    expect(after.feed).toHaveLength(0);
  });

  it("한국시간 자정에는 날짜·오늘 상태·달력을 갱신한다", async () => {
    vi.setSystemTime(new Date("2026-09-30T14:59:59Z"));
    expect((await getAppData({ participantId: "10" })).todayStatus).toBe("missed");
    vi.setSystemTime(new Date("2026-09-30T15:00:00Z"));
    const next = await getAppData({ participantId: "10" });
    expect(next.month).toBe("2026-10");
    expect(next.todayStatus).toBe("pending");
    expect(next.calendar[0].date).toBe("2026-10-01");
  });

  it("미래 시각의 제출은 그 시각에 캐시를 만료시킨 뒤 표시한다", async () => {
    await POST(request("10"));
    mocks.tables.submissions[0].submitted_at = "2026-09-15T12:05:00Z";
    expect((await getAppData({ participantId: "10" })).feed).toHaveLength(0);
    vi.setSystemTime(new Date("2026-09-15T12:05:00Z"));
    const next = await getAppData({ participantId: "10" });
    expect(next.feed).toHaveLength(1);
    expect(next.todayStatus).toBe("completed");
  });
});

describe("종료 기수 기록 분리", () => {
  it("홈에서 과거 상세를 읽지 않고 기수 통계와 달력·개인 기록·보관함을 유지한다", async () => {
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    mocks.tables.submissions = Array.from({ length: 1016 }, (_, i) => ({
      id: i + 1, challenge_id: 1, participant_id: i % 2 ? 11 : 10,
      submitted_at: new Date(Date.UTC(2026, 8, 1 + (i % 120), 1, i % 60)).toISOString(),
      title: "과제 " + i, description: "원본 설명", url: "https://example.com/" + i, is_featured: i === 1,
    }));
    const original = structuredClone(mocks.tables.submissions);
    const participantId = "10";
    mocks.columns.mockClear();
    const home = await getAppData({ view: "home", participantId });
    expect(mocks.columns.mock.calls.filter(([table]) => table === "submissions"))
      .toEqual(Array(2).fill(["submissions", "id,participant_id,submitted_at,is_featured"]));
    expect(home.personalRecords).toEqual([]);
    expect(home.feed).toEqual([]);
    const size = Buffer.byteLength(JSON.stringify(mocks.tables.dashboard_snapshot[0].payload));
    console.info("compressed fixture bytes", size);
    expect(size).toBeLessThan(50000);
    const growth = await getAppData({ view: "growth", participantId });
    expect(growth.personalRecords).toHaveLength(508);
    expect(growth.progress).toEqual(home.progress);
    const calendar = await getAppData({ view: "home", month: "2026-09", participantId });
    expect(calendar.calendar[0].submissions[0].url).toBe("https://example.com/0");
    expect(calendar.progress).toEqual(home.progress);
    const feed = await getAppData({ view: "feed", date: "2026-09-02" });
    expect(feed.feed.some(row => row.id === "2")).toBe(true);
    const saved = await getAppData({ view: "feed", date: "all", saved: "2" });
    expect(saved.feed.map(row => row.id)).toEqual(["2"]);
    const legacy = await getAppData({ date: "all", participantId });
    expect(legacy.feed).toHaveLength(1016);
    expect(legacy.personalRecords).toEqual(growth.personalRecords);
    expect(legacy.progress).toEqual(home.progress);
    expect(mocks.tables.submissions).toEqual(original);
  });
});
