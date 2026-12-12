import { describe, expect, it } from "vitest";
import {
  formatAuditAction,
  formatAuditEntity,
  recentSevenDayCounts,
  submissionCardCopy,
} from "./ui-helpers";

describe("submissionCardCopy", () => {
  it("명시된 제목이 있으면 그대로 사용한다", () => {
    expect(
      submissionCardCopy({
        title: "회의록 3줄 요약",
        description: "실무에서 바로 써봤어요.",
        url: "https://chatgpt.com/share/abc12345",
      }),
    ).toEqual({
      title: "회의록 3줄 요약",
      body: "실무에서 바로 써봤어요.",
      isUntitled: false,
    });
  });

  it("제목이 없으면 메모 첫 줄을 대체 제목으로 쓰고 나머지 줄만 본문으로 남긴다", () => {
    expect(
      submissionCardCopy({
        title: null,
        description: "첫 줄을 제목처럼 썼어요\n둘째 줄은 부가 설명입니다",
        url: "https://chatgpt.com/share/demo-1234",
      }),
    ).toEqual({
      title: "첫 줄을 제목처럼 썼어요",
      body: "둘째 줄은 부가 설명입니다",
      isUntitled: false,
    });

    expect(
      submissionCardCopy({
        title: "   ",
        description: "한 줄짜리 메모",
        url: "https://chatgpt.com/share/demo-1234",
      }),
    ).toEqual({
      title: "한 줄짜리 메모",
      body: null,
      isUntitled: false,
    });
  });

  it("제목과 메모가 모두 없으면 HTML 파일명이나 의미 있는 링크 제목을 사용한다", () => {
    expect(
      submissionCardCopy({
        title: null,
        description: null,
        htmlFileName: "prompt-quiz.html",
        url: "/submissions/42",
      }),
    ).toEqual({
      title: "prompt-quiz.html",
      body: null,
      isUntitled: false,
    });

    expect(
      submissionCardCopy({
        title: null,
        description: null,
        url: "https://my-site.netlify.app/weekly-summary",
      }),
    ).toEqual({
      title: "weekly summary",
      body: null,
      isUntitled: false,
    });
  });

  it("제목·메모·읽을 수 있는 링크 제목이 모두 없으면 제목 없음을 표시한다", () => {
    expect(
      submissionCardCopy({
        title: null,
        description: null,
        url: "https://gemini.google.com/share/demo-yujin-2026-04-01",
      }),
    ).toEqual({
      title: "제목 없음",
      body: null,
      isUntitled: true,
    });
  });
});

describe("recentSevenDayCounts", () => {
  it("한국시간 기준으로 오늘 포함 최근 7일의 일별 제출 수를 계산한다", () => {
    const days = recentSevenDayCounts(
      [
        { submittedAt: "2026-09-14T02:00:00Z" }, // 2026-09-14 KST
        { submittedAt: "2026-09-14T11:30:00Z" }, // 2026-09-14 KST
        { submittedAt: "2026-09-12T15:30:00Z" }, // 2026-09-13 KST
        { submittedAt: "2026-09-01T02:00:00Z" }, // older than 7 days
      ],
      "2026-09-14T05:00:00Z",
    );

    expect(days).toHaveLength(7);
    expect(days[0]?.date).toBe("2026-09-08");
    expect(days[5]).toMatchObject({ date: "2026-09-13", count: 1, isToday: false });
    expect(days[6]).toMatchObject({ date: "2026-09-14", count: 2, isToday: true });
  });
});

describe("audit Korean formatting", () => {
  it("영문 변경 기록 코드를 자연스러운 한국어 문장으로 변환한다", () => {
    expect(formatAuditAction("delete", "submission")).toBe("프롬프트 삭제");
    expect(formatAuditAction("create_manual", "submission")).toBe("프롬프트 수기 등록");
    expect(formatAuditAction("feature", "submission")).toBe("추천 사례 지정");
    expect(formatAuditAction("payment_update+payment_confirm_update", "participant")).toBe(
      "참가자 납부 금액 변경 · 납부 확인일 변경",
    );
    expect(formatAuditAction("activate", "challenge")).toBe("운영 기수로 전환");
    expect(formatAuditEntity("excluded_date")).toBe("운영 제외일");
  });
});
