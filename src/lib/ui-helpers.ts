import { kstDateKey } from "@/lib/time";
import type { Submission } from "@/lib/types";

const GENERIC_PATH_SEGMENTS = new Set([
  "share",
  "s",
  "c",
  "g",
  "chat",
  "chats",
  "app",
  "artifact",
  "artifacts",
  "public",
  "view",
  "preview",
  "index",
  "index.html",
  "index.htm",
]);

function looksLikeRandomToken(segment: string): boolean {
  const cleaned = segment.replace(/\.(html?|php|aspx?)$/i, "");
  if (!cleaned) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleaned)) return true;
  if (/^[0-9a-f]{8,}$/i.test(cleaned)) return true;
  if (/^(demo|share|chat|prompt)[-_][a-z0-9-]+$/i.test(cleaned)) return true;
  if (/^[a-z0-9_-]{14,}$/i.test(cleaned) && /\d/.test(cleaned) && !/[가-힣]/.test(cleaned)) {
    return true;
  }
  return false;
}

function deriveLinkTitle(submission: Pick<Submission, "url" | "htmlFileName">): string | null {
  const htmlName = submission.htmlFileName?.trim();
  if (htmlName) return htmlName;
  try {
    const parsed = new URL(submission.url);
    const segments = parsed.pathname
      .split("/")
      .map((part) => {
        try {
          return decodeURIComponent(part).trim();
        } catch {
          return part.trim();
        }
      })
      .filter(Boolean);
    const candidate = [...segments]
      .reverse()
      .find((segment) => !GENERIC_PATH_SEGMENTS.has(segment.toLowerCase()) && !looksLikeRandomToken(segment));
    if (!candidate) return null;
    const readable = candidate
      .replace(/\.(html?|htm)$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return readable.length >= 2 ? readable : null;
  } catch {
    return null;
  }
}

export function submissionCardCopy(
  submission: Pick<Submission, "title" | "description" | "url" | "htmlFileName">,
): { title: string; body: string | null; isUntitled: boolean } {
  const explicitTitle = submission.title?.trim();
  const rawDescription = submission.description?.trim() ?? "";

  if (explicitTitle) {
    return {
      title: explicitTitle,
      body: rawDescription || null,
      isUntitled: false,
    };
  }

  if (rawDescription) {
    const lines = rawDescription
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const [firstLine, ...rest] = lines;
    if (firstLine) {
      return {
        title: firstLine,
        body: rest.length > 0 ? rest.join("\n") : null,
        isUntitled: false,
      };
    }
  }

  const linkTitle = deriveLinkTitle(submission);
  if (linkTitle) {
    return {
      title: linkTitle,
      body: null,
      isUntitled: false,
    };
  }

  return {
    title: "제목 없음",
    body: null,
    isUntitled: true,
  };
}

export type RecentDayCount = {
  date: string;
  shortLabel: string;
  weekday: string;
  count: number;
  isToday: boolean;
};

function addDays(dateKey: string, delta: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + delta));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

export function recentSevenDayCounts(
  records: ReadonlyArray<Pick<Submission, "submittedAt">>,
  nowIso: string,
): RecentDayCount[] {
  const today = kstDateKey(nowIso);
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  const counts = new Map<string, number>();

  for (const record of records) {
    const key = kstDateKey(record.submittedAt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index - 6);
    const weekday = weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()];
    return {
      date,
      shortLabel: `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`,
      weekday,
      count: counts.get(date) ?? 0,
      isToday: date === today,
    };
  });
}

const ENTITY_LABELS: Record<string, string> = {
  submission: "프롬프트",
  participant: "참가자",
  challenge: "기수",
  exemption: "면제일",
  excluded_date: "운영 제외일",
  penalty_rate: "벌금 규칙",
  notice: "공지사항",
  operator: "운영자",
  daily_mission: "3분 미션",
};

const PARTICIPANT_CHANGE_LABELS: Record<string, string> = {
  leave_update: "퇴장일 변경",
  payment_update: "납부 금액 변경",
  payment_confirm_update: "납부 확인일 변경",
  activation_update: "활성 상태 변경",
};

const EXACT_AUDIT_LABELS: Record<string, string> = {
  "submission:create": "프롬프트 등록",
  "submission:create_manual": "프롬프트 수기 등록",
  "submission:update": "프롬프트 수정",
  "submission:delete": "프롬프트 삭제",
  "submission:feature": "추천 사례 지정",
  "submission:unfeature": "추천 사례 해제",
  "participant:create": "참가자 등록",
  "participant:update": "참가자 정보 수정",
  "participant:delete": "참가자 삭제",
  "participant:test_push": "테스트 알림 발송",
  "challenge:create": "기수 생성",
  "challenge:update": "기수 정보 수정",
  "challenge:activate": "운영 기수로 전환",
  "challenge:delete": "기수 삭제",
  "exemption:create": "면제일 등록",
  "exemption:delete": "면제일 삭제",
  "excluded_date:create": "운영 제외일 등록",
  "excluded_date:delete": "운영 제외일 삭제",
  "penalty_rate:create": "벌금 규칙 추가",
  "penalty_rate:update": "벌금 규칙 수정",
  "penalty_rate:delete": "벌금 규칙 삭제",
  "notice:create": "공지사항 등록",
  "notice:update": "공지사항 수정",
  "notice:delete": "공지사항 삭제",
  "operator:create": "운영자 추가",
  "operator:update": "운영자 정보 수정",
  "operator:delete": "운영자 삭제",
  "daily_mission:create": "3분 미션 예약",
  "daily_mission:update": "3분 미션 수정",
  "daily_mission:delete": "예약 미션 삭제",
};

const GENERIC_ACTION_LABELS: Record<string, string> = {
  create: "등록",
  create_manual: "수기 등록",
  update: "수정",
  delete: "삭제",
  activate: "운영 전환",
  feature: "추천 지정",
  unfeature: "추천 해제",
  test_push: "테스트 알림 발송",
};

export function formatAuditEntity(entityType: string): string {
  return ENTITY_LABELS[entityType] ?? entityType;
}

export function formatAuditAction(action: string, entityType: string): string {
  const exact = EXACT_AUDIT_LABELS[`${entityType}:${action}`];
  if (exact) return exact;

  if (entityType === "participant" && action.includes("+")) {
    const parts = action
      .split("+")
      .map((part) => PARTICIPANT_CHANGE_LABELS[part] ?? GENERIC_ACTION_LABELS[part] ?? part);
    return `참가자 ${parts.join(" · ")}`;
  }

  if (entityType === "participant" && PARTICIPANT_CHANGE_LABELS[action]) {
    return `참가자 ${PARTICIPANT_CHANGE_LABELS[action]}`;
  }

  const entityLabel = formatAuditEntity(entityType);
  const actionLabel = GENERIC_ACTION_LABELS[action] ?? action;
  return `${entityLabel} ${actionLabel}`;
}
