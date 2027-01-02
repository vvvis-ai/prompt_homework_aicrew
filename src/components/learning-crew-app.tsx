"use client";

import {
  ArrowRight,
  Bookmark,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  ExternalLink,
  Flame,
  Globe,
  Home,
  Link2,
  LogOut,
  Megaphone,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { canParticipantEdit, formatKstTime, formatRemainingUntilCutoff, kstDateKey } from "@/lib/time";
import { daysUntil } from "@/lib/business";
import { getSubmissionUrlError } from "@/lib/url";
import { recentSevenDayCounts, submissionCardCopy } from "@/lib/ui-helpers";
import type { AppData, CalendarDay, DailyStatus, Submission } from "@/lib/types";
import { ReminderCard, WeekRecord } from "./habit-cards";
import { ParticipantDirectory } from "./participant-directory";
import { ShareLinkHelp } from "./share-link-help";
import { ChallengeDashboard } from "./challenge-dashboard";
import { challengeTimeline } from "@/lib/challenge-progress";
import { HtmlFileInput } from "./html-file-input";
import { HtmlSubmissionPreview } from "./html-submission-preview";
import { WebsiteSubmissionPreview } from "./website-submission-preview";
import { AiAssistant } from "./ai-assistant";
import { APP_SEARCH_MAX_LENGTH, fetchAppData } from "@/lib/app-refresh";

type Tab = "home" | "submit" | "feed" | "growth";
type FeedTab = "all" | "featured" | "saved";
type PaginationItem = number | `ellipsis-${number}`;

const GROWTH_RECORDS_PER_PAGE = 6;

function paginationItems(currentPage: number, totalPages: number): PaginationItem[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);

  const pages = [...new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1])]
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);

  return pages.flatMap((page, index) => {
    const previousPage = pages[index - 1];
    return previousPage && page - previousPage > 1
      ? [`ellipsis-${previousPage}` as const, page]
      : [page];
  });
}

const statusContent: Record<DailyStatus, { icon: string; title: string; detail: string; tone: string }> = {
  completed: { icon: "✅", title: "오늘도 AI를 써봤어요", detail: "오늘의 제출 완료! 작은 실천이 하나 더 쌓였어요.", tone: "status-completed" },
  pending: { icon: "🌱", title: "오늘, AI와 3분 어때요?", detail: "한 번 써보고 23:00까지 링크를 남겨주세요.", tone: "status-pending" },
  missed: { icon: "🌙", title: "오늘의 제출은 마감됐어요", detail: "오늘은 미제출로 기록됐어요. 다음 대상일에 다시 시작해요. 링크 공유는 계속할 수 있어요.", tone: "status-missed" },
  exempt: { icon: "🟦", title: "오늘은 면제일입니다", detail: "스트릭은 그대로 유지됩니다.", tone: "status-exempt" },
  excluded: { icon: "🎉", title: "오늘은 숙제 없는 날입니다", detail: "쉬어가도 좋고, AI 활용 사례를 공유해도 좋아요.", tone: "status-excluded" },
  future: { icon: "📅", title: "아직 오지 않은 날입니다", detail: "미래 날짜에는 상태를 표시하지 않습니다.", tone: "status-excluded" },
  not_enrolled: { icon: "👋", title: "숙제 대상 기간이 아닙니다", detail: "참여 기간을 확인해주세요.", tone: "status-excluded" },
};

const statusMark: Record<DailyStatus, string> = {
  completed: "✅",
  pending: "·",
  missed: "❌",
  exempt: "🟦",
  excluded: "",
  future: "",
  not_enrolled: "",
};

const statusLabel: Record<DailyStatus, string> = {
  completed: "제출 완료",
  pending: "오늘 도전",
  missed: "미제출",
  exempt: "면제",
  excluded: "숙제 없는 날",
  future: "예정",
  not_enrolled: "참여 기간 아님",
};

const feedTabMeta: Record<FeedTab, { heading: string; eyebrow: string }> = {
  all: { heading: "공유 피드", eyebrow: "함께 배우기" },
  featured: { heading: "따라 해볼 사례", eyebrow: "운영진 추천 사례" },
  saved: { heading: "내가 저장한 프롬프트", eyebrow: "북마크 보관함" },
};

function addDate(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function shiftMonth(monthKey: string, amount: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function displayDate(dateKey: string) {
  const [year, month, day] = dateKey.split("-");
  return `${year}.${month}.${day}`;
}

function hostLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function challengeProgress(data: AppData) {
  if (!data.challenge) return 0;
  return challengeTimeline(data.challenge, kstDateKey(data.now)).percent;
}

function FeedCardSkeleton() {
  return (
    <article className="feed-card" aria-hidden="true">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="skeleton-block size-8 rounded-xl" />
            <div className="skeleton-block h-4 w-20" />
            <div className="skeleton-block h-4 w-28" />
          </div>
          <div className="skeleton-block mt-3 h-6 w-3/4" />
          <div className="skeleton-block mt-2 h-4 w-full" />
        </div>
        <div className="skeleton-block h-11 w-20 rounded-xl" />
      </div>
      <div className="skeleton-block mt-3 h-9 w-36 rounded-xl" />
    </article>
  );
}

// Keep the initial HTML cheap: load data and render the dashboard in the browser.
// Cloudflare's CPU limit can terminate SSR before an error boundary can respond.
export function LearningCrewLoader() {
  const [initialData, setInitialData] = useState<AppData | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchAppData(new URLSearchParams({ view: "home" }), controller.signal)
      .then(setInitialData)
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [attempt]);

  if (initialData) return <LearningCrewApp initialData={initialData} />;

  if (error) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <section className="surface-card w-full">
          <span className="brand-mark mx-auto">AI</span>
          <h1 className="mt-4 text-2xl font-black">AI 러닝크루</h1>
          <p role="status" className="mt-2 text-[15px] font-semibold text-slate-700">{error}</p>
          <button
            className="primary-button mt-5"
            type="button"
            onClick={() => { setError(""); setAttempt((value) => value + 1); }}
          >
            다시 시도
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-10" aria-busy="true">
      <div className="mx-auto w-full max-w-6xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="brand-mark">AI</span>
            <div>
              <p className="text-sm font-bold text-blue-700">부산 동구</p>
              <h1 className="text-xl font-extrabold tracking-tight">AI 러닝크루</h1>
            </div>
          </div>
          <span role="status" className="sr-only">크루 현황을 불러오고 있어요.</span>
        </div>

        <div className="preselect-layout mt-6" aria-hidden="true">
          <div className="preselect-challenge">
            <div className="surface-card grid gap-3">
              <div className="skeleton-block h-4 w-24" />
              <div className="skeleton-block h-8 w-48" />
              <div className="skeleton-block h-4 w-40" />
            </div>
          </div>
          <div className="preselect-dashboard">
            <div className="surface-card grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="skeleton-block h-28 w-full rounded-2xl" />
                <div className="skeleton-block h-28 w-full rounded-2xl" />
              </div>
              <div className="skeleton-block h-48 w-full rounded-2xl" />
            </div>
          </div>
          <div className="preselect-participants">
            <div className="surface-card grid gap-3">
              <div className="skeleton-block h-6 w-44" />
              <div className="grid grid-cols-2 gap-3">
                <div className="skeleton-block h-16 rounded-2xl" />
                <div className="skeleton-block h-16 rounded-2xl" />
                <div className="skeleton-block h-16 rounded-2xl" />
                <div className="skeleton-block h-16 rounded-2xl" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export function LearningCrewApp({ initialData }: { initialData: AppData }) {
  const [data, setData] = useState(initialData);
  const [participantId, setParticipantId] = useState("");
  const [tab, setTab] = useState<Tab>("home");
  const [feedTab, setFeedTab] = useState<FeedTab>("all");
  const [feedDate, setFeedDate] = useState(kstDateKey(initialData.now));
  const [month, setMonth] = useState(initialData.month);
  const [search, setSearch] = useState("");
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [selectedDay, setSelectedDay] = useState<CalendarDay | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [receipt, setReceipt] = useState<{ onTime: boolean; url: string } | null>(null);
  const [remaining, setRemaining] = useState<string | null>(null);
  const [submissionKind, setSubmissionKind] = useState<"link" | "html">("link");
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [editHtmlFile, setEditHtmlFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<Submission | null>(null);
  const [submissionUrlError, setSubmissionUrlError] = useState<string | null>(null);
  const [editUrlError, setEditUrlError] = useState<string | null>(null);
  const [growthPage, setGrowthPage] = useState(1);
  const [noticeExpanded, setNoticeExpanded] = useState(true);

  const savedOnly = feedTab === "saved";
  const featuredOnly = feedTab === "featured";
  const savedIds = savedOnly && tab === "feed" ? bookmarks.filter(id => /^\d+$/.test(id)).join(",") : undefined;
  const queryDate = feedTab === "all" ? feedDate : "all";

  useEffect(() => {
    const update = () => setRemaining(formatRemainingUntilCutoff(new Date()));
    update();
    const timer = window.setInterval(update, 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedParticipantId = window.localStorage.getItem("aicrew_participant_id") ?? "";
      setBusy(Boolean(savedParticipantId));
      setParticipantId(savedParticipantId);
      try {
        setBookmarks(JSON.parse(window.localStorage.getItem("aicrew_bookmarks") ?? "[]"));
      } catch {
        setBookmarks([]);
      }
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated || (!participantId && !refreshAttempt)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBusy(true);
      const params = new URLSearchParams({
        view: tab,
        ...(savedIds !== undefined && savedIds.length <= 3000 ? { saved: savedIds } : {}),
        date: queryDate,
        month,
        featuredOnly: String(featuredOnly),
      });
      if (participantId) params.set("participantId", participantId);
      if (search.trim()) params.set("search", search.trim());
      try {
        const result = await fetchAppData(params, controller.signal);
        setData(result);
        setRefreshError("");
      } catch (error) {
        if (!controller.signal.aborted && (error as Error).name !== "AbortError") {
          setRefreshError((error as Error).message);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, search ? 250 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tab, savedIds, featuredOnly, hydrated, month, participantId, queryDate, search, refreshAttempt]);

  useEffect(() => {
    if (!hydrated || !participantId) return;
    const controller = new AbortController();
    let updating = false;
    const update = () => {
      if (document.visibilityState !== "visible") return;
      if (updating) return;
      updating = true;
      const params = new URLSearchParams({
        participantId,
        view: tab,
        ...(savedIds !== undefined && savedIds.length <= 3000 ? { saved: savedIds } : {}),
        date: queryDate,
        month,
        featuredOnly: String(featuredOnly),
        search,
      });
      fetchAppData(params, controller.signal)
        .then((result) => { setData(result); setRefreshError(""); })
        .catch(() => {})
        .finally(() => { updating = false; });
    };
    const timer = window.setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [tab, savedIds, hydrated, participantId, queryDate, month, featuredOnly, search]);

  const chooseParticipant = (id: string) => {
    setBusy(true);
    setReceipt(null);
    setSubmissionUrlError(null);
    window.localStorage.setItem("aicrew_participant_id", id);
    setParticipantId(id);
    setGrowthPage(1);
    setTab("home");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const changeParticipant = () => {
    window.localStorage.removeItem("aicrew_participant_id");
    setParticipantId("");
    setData(initialData);
    setGrowthPage(1);
    setTab("home");
  };

  const toggleBookmark = (submission: Submission) => {
    const isCurrentlySaved = bookmarks.includes(submission.id);
    const next = isCurrentlySaved
      ? bookmarks.filter((id) => id !== submission.id)
      : [...bookmarks, submission.id];
    setBookmarks(next);
    window.localStorage.setItem("aicrew_bookmarks", JSON.stringify(next));
    setToast(isCurrentlySaved ? "저장한 프롬프트에서 제외했어요." : "저장한 프롬프트에 담았어요.");
  };

  const refresh = async () => {
    const params = new URLSearchParams({
      participantId,
      view: tab,
      ...(savedIds !== undefined && savedIds.length <= 3000 ? { saved: savedIds } : {}),
      date: queryDate,
      month,
      featuredOnly: String(featuredOnly),
    });
    if (search.trim()) params.set("search", search.trim());
    const result = await fetchAppData(params);
    setData(result);
    setRefreshError("");
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const urlError = submissionKind === "html" ? null : getSubmissionUrlError(String(formData.get("url") ?? ""));
    if (submissionKind === "html" && !htmlFile) { setToast("HTML 파일을 선택해주세요."); return; }
    setSubmissionUrlError(urlError);
    if (urlError) {
      form.querySelector<HTMLInputElement>('input[name="url"]')?.focus();
      return;
    }
    setBusy(true);
    setToast("");
    try {
      formData.set("participantId", participantId);
      if (htmlFile && submissionKind === "html") formData.set("file", htmlFile);
      const response = await fetch("/api/submissions", {
        method: "POST",
        headers: submissionKind === "html" ? undefined : { "Content-Type": "application/json" },
        body: submissionKind === "html" ? formData : JSON.stringify({
          participantId,
          title: formData.get("title"),
          url: formData.get("url"),
          description: formData.get("description"),
          password: formData.get("password"),
        }),
      });
      const result = (await response.json()) as { error?: string; onTime?: boolean; submission?: { url?: string } };
      if (!response.ok) {
        setToast(result.error ?? "링크를 등록하지 못했습니다.");
        return;
      }
      form.reset();
      setHtmlFile(null);
      setReceipt({ onTime: Boolean(result.onTime), url: result.submission?.url ?? String(formData.get("url")) });
      setToast(
        data.sharingOnly ? "✅ 프롬프트를 공유했습니다."
          : result.onTime
          ? "✅ 오늘 숙제를 완료했습니다."
          : "✅ 제출물이 등록되었습니다. 마감시간 이후 등록되어 오늘 숙제 완료에는 반영되지 않습니다.",
      );
      try {
        await refresh();
      } catch {
        setToast("✅ 제출물이 등록되었습니다. 제출 현황을 불러오지 못했으니 잠시 후 새로고침해 주세요.");
      }
    } catch {
      setToast("연결이 원활하지 않습니다. 입력 내용을 유지했어요. 제출 현황을 확인한 뒤 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    const formData = new FormData(event.currentTarget);
    const urlError = editing.htmlFileName ? null : getSubmissionUrlError(String(formData.get("url") ?? ""));
    setEditUrlError(urlError);
    if (urlError) {
      event.currentTarget.querySelector<HTMLInputElement>('input[name="url"]')?.focus();
      return;
    }
    setBusy(true);
    try {
      formData.set("participantId", participantId);
      if (editHtmlFile) formData.set("file", editHtmlFile);
      const response = await fetch(`/api/submissions/${editing.id}`, {
        method: "PATCH",
        headers: editHtmlFile ? undefined : { "Content-Type": "application/json" },
        body: editHtmlFile ? formData : JSON.stringify({
          participantId,
          password: formData.get("password"),
          title: formData.get("title"),
          url: editing.htmlFileName ? undefined : formData.get("url"),
          description: formData.get("description"),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "수정하지 못했습니다.");
      setToast("프롬프트를 수정했습니다.");
      setEditing(null);
      await refresh();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "수정하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const removeEdit = async (password: string) => {
    if (!editing) return;
    const isLastValid = data.calendar.some(
      (day) =>
        day.date === kstDateKey(editing.submittedAt) &&
        day.status === "completed" &&
        day.submissions.length === 1,
    );
    const message = isLastValid
      ? "이 링크를 삭제하면 오늘 숙제가 미완료 상태가 될 수 있습니다. 정말 삭제할까요?"
      : "이 제출물을 삭제하면 되돌릴 수 없습니다. 정말 삭제할까요?";
    if (!window.confirm(message)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/submissions/${editing.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId, password }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "삭제하지 못했습니다.");
      setToast("프롬프트를 삭제했습니다.");
      setEditing(null);
      await refresh();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "삭제하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const visibleFeed = useMemo(
    () => (savedOnly ? data.feed.filter((submission) => bookmarks.includes(submission.id)) : data.feed),
    [bookmarks, data.feed, savedOnly],
  );
  const growthTotalPages = Math.max(1, Math.ceil(data.personalRecords.length / GROWTH_RECORDS_PER_PAGE));
  const currentGrowthPage = Math.min(growthPage, growthTotalPages);
  const visibleGrowthRecords = data.personalRecords.slice(
    (currentGrowthPage - 1) * GROWTH_RECORDS_PER_PAGE,
    currentGrowthPage * GROWTH_RECORDS_PER_PAGE,
  );
  const growthPaginationItems = paginationItems(currentGrowthPage, growthTotalPages);
  const recent7Days = useMemo(
    () => recentSevenDayCounts(data.personalRecords, data.now),
    [data.personalRecords, data.now],
  );
  const recent7Max = Math.max(1, ...recent7Days.map((day) => day.count));
  const recent7Total = recent7Days.reduce((sum, day) => sum + day.count, 0);

  if (!data.challenge) {
    return (
      <main className="grid min-h-screen place-items-center px-5">
        <section className="surface-card max-w-md text-center">
          <CalendarDays className="mx-auto text-blue-600" size={34} />
          <h1 className="mt-4 text-2xl font-extrabold">현재 진행 중인 기수가 없습니다</h1>
          <p className="mt-2 text-[15px] leading-7 text-slate-700">관리자가 새 기수를 활성화하면 참가를 시작할 수 있어요.</p>
          <Link className="secondary-button mt-5" href="/admin">관리자 화면으로 이동</Link>
        </section>
      </main>
    );
  }

  const progress = challengeProgress(data);
  const status = statusContent[data.todayStatus];
  const selectedParticipant = data.selectedParticipant;
  const completionRate = data.summary.completionRate;
  const previousCompletionRate = data.summary.previousMonthCompletionRate;
  const rateChange = completionRate !== null && previousCompletionRate !== null
    ? completionRate - previousCompletionRate
    : null;
  const firstDayOffset = data.calendar[0]
    ? (new Date(`${data.calendar[0].date}T00:00:00Z`).getUTCDay() + 6) % 7
    : 0;
  const todayKey = kstDateKey(data.now);

  if (!participantId || (!selectedParticipant && hydrated && !busy)) {
    return (
      <main className="min-h-screen px-4 py-6 sm:px-8 sm:py-10">
        <div className="mx-auto w-full max-w-6xl">
          <BrandHeader demo={data.demo} />
          <div className="preselect-layout mt-6">
            <div className="preselect-challenge">
              <ChallengeCard data={data} progress={progress} />
            </div>
            <div className="preselect-dashboard">
              <ChallengeDashboard challenge={data.challenge} progress={data.progress} now={data.now} />
            </div>
            <div className="preselect-participants">
              <ParticipantDirectory groups={data.participantGroups} onChoose={chooseParticipant} />
            </div>
            <div className="preselect-footer">
              <p className="text-center text-sm font-medium leading-6 text-slate-600">
                선택한 이름은 이 기기에만 저장되며 언제든 바꿀 수 있어요.
              </p>
              <Link
                className="mx-auto mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 hover:bg-white hover:text-blue-700"
                href="/admin"
              >
                <ShieldCheck size={17} aria-hidden="true" /> 관리자 화면
              </Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const currentFeedHeader = feedTabMeta[feedTab];

  return (
    <main className="min-h-screen px-4 pb-28 pt-5 sm:px-8 lg:pb-10">
      <div className="mx-auto w-full max-w-5xl">
        <BrandHeader
          demo={data.demo}
          onChangeParticipant={changeParticipant}
          participantName={selectedParticipant?.name}
        />
        <div className="mt-5 grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
          {/* Sticky Desktop Left Sidebar */}
          <aside className="hidden lg:sticky lg:top-5 lg:block lg:max-h-[calc(100dvh-2.5rem)] lg:self-start lg:overflow-y-auto">
            <ChallengeCard data={data} progress={progress} compact />
            <DesktopNav
              tab={tab}
              onChange={(nextTab) => {
                if (nextTab === "growth") setGrowthPage(1);
                setTab(nextTab);
              }}
            />
          </aside>

          <section className="min-w-0">
            {tab === "home" && (
              <div className="grid gap-5">
                {/* 1. Today Status Card FIRST on Home */}
                {data.sharingOnly ? (
                  <section className="surface-card">
                    <p className="text-sm font-bold text-blue-700">자율 공유</p>
                    <h1 className="mt-2 text-2xl font-black">{selectedParticipant?.name}님의 프롬프트를 나눠주세요</h1>
                    <p className="mt-3 text-[15px] leading-7 text-slate-700">
                      원하는 날 자유롭게 공유해주세요. 챌린지 참여 의무와 미등록에 따른 금액 차감은 없습니다.
                    </p>
                    <p className="mt-3 text-[15px] font-bold text-slate-900">
                      이번 달 공유한 링크 {data.summary.totalLinks}개
                    </p>
                    <button className="primary-button mt-4" type="button" onClick={() => setTab("submit")}>
                      프롬프트 공유하기 <ArrowRight size={19} aria-hidden="true" />
                    </button>
                  </section>
                ) : (
                  <section className={`status-card ${status.tone}`}>
                    <span className="text-4xl" aria-hidden="true">{status.icon}</span>
                    <div className="min-w-0 flex-1">
                      <p className="tabular text-sm font-extrabold">{displayDate(todayKey)}</p>
                      <h1 className="mt-1 text-2xl font-black tracking-tight">{status.title}</h1>
                      <p className="mt-1.5 text-[15px] font-semibold leading-relaxed">{status.detail}</p>
                      {data.todayStatus === "pending" && remaining && (
                        <p className="tabular mt-2 text-sm font-black" role="status">
                          23:00까지 {remaining} 남았어요
                        </p>
                      )}
                    </div>
                    {data.todayStatus === "pending" && (
                      <button className="white-button" type="button" onClick={() => setTab("submit")}>
                        링크 등록하기 <ArrowRight size={17} aria-hidden="true" />
                      </button>
                    )}
                  </section>
                )}

                {/* 2. Collapsible Notice Card & Penalty Notice */}
                {data.notices[0] && (
                  <article className="notice-card" aria-labelledby="home-notice-title">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Megaphone className="notice-icon mt-0.5" size={20} aria-hidden="true" />
                        <div className="notice-copy">
                          <span className="notice-badge">공지사항</span>
                          <h2 className="notice-title mt-1.5" id="home-notice-title">
                            {data.notices[0].title}
                          </h2>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="action-chip-button shrink-0 !border-orange-300 !bg-white/85 !text-orange-950"
                        aria-expanded={noticeExpanded}
                        aria-controls="home-notice-body"
                        title={noticeExpanded ? "공지 내용 접기" : "공지 내용 펼치기"}
                        onClick={() => setNoticeExpanded((open) => !open)}
                      >
                        {noticeExpanded ? (
                          <>
                            <ChevronUp size={16} aria-hidden="true" />
                            <span>접기</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown size={16} aria-hidden="true" />
                            <span>펼치기</span>
                          </>
                        )}
                      </button>
                    </div>
                    {noticeExpanded && (
                      <p id="home-notice-body" className="notice-content pl-7">
                        {data.notices[0].content}
                      </p>
                    )}
                  </article>
                )}

                <PenaltyNotice notice={data.penaltyNotice} now={data.now} />

                {/* 3. Week Record & Visually Distinct Static vs Interactive Stat Cards */}
                {!data.sharingOnly && (
                  <>
                    <WeekRecord days={data.habit.week} />
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <StatCard label="완료" value={data.summary.completedDays} suffix="일" icon={<CheckCircle2 size={19} aria-hidden="true" />} />
                      <StatCard label="미제출" value={data.summary.missedDays} suffix="일" icon={<Clock3 size={19} aria-hidden="true" />} />
                      <InteractiveStatCard
                        label="등록 링크"
                        value={data.summary.totalLinks}
                        suffix="개"
                        hint="기록 보기"
                        icon={<Link2 size={19} aria-hidden="true" />}
                        onClick={() => {
                          setGrowthPage(1);
                          setTab("growth");
                        }}
                      />
                      <StatCard label="현재 스트릭" value={data.summary.streak} suffix="일" icon={<Flame size={19} aria-hidden="true" />} />
                    </div>
                  </>
                )}

                {/* 4. AI Prompt Helper */}
                <AiAssistant key={participantId} participantId={participantId} />

                {/* 5. Monthly Calendar */}
                <section className="surface-card">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="이전 달"
                      title="이전 달"
                      onClick={() => setMonth(shiftMonth(month, -1))}
                    >
                      <ChevronLeft size={20} />
                    </button>
                    <div className="text-center">
                      <p className="text-sm font-bold text-slate-600">나의 월별 현황</p>
                      <h2 className="tabular text-xl font-extrabold">{month.replace("-", "년 ")}월</h2>
                    </div>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="다음 달"
                      title="다음 달"
                      onClick={() => setMonth(shiftMonth(month, 1))}
                    >
                      <ChevronRight size={20} />
                    </button>
                  </div>
                  <div className="calendar-grid mt-5 text-center text-[13px] font-bold text-slate-600">
                    {["월", "화", "수", "목", "금", "토", "일"].map((day) => (
                      <span key={day} className="py-1">{day}</span>
                    ))}
                    {Array.from({ length: firstDayOffset }, (_, index) => <span key={`blank-${index}`} />)}
                    {data.calendar.map((day) => (
                      <button
                        className={`calendar-day calendar-${day.status}`}
                        key={day.date}
                        type="button"
                        onClick={() => setSelectedDay(day)}
                        aria-label={`${displayDate(day.date)} ${data.sharingOnly ? `공유 링크 ${day.submissions.length}개` : statusLabel[day.status]}`}
                      >
                        <span>{day.day}</span>
                        <strong>{data.sharingOnly ? (day.submissions.length > 0 ? "🔗" : "-") : statusMark[day.status]}</strong>
                      </button>
                    ))}
                  </div>
                  <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-[14px] font-semibold text-slate-700">
                    {data.sharingOnly ? (
                      <span>🔗 프롬프트 공유한 날</span>
                    ) : (
                      <>
                        <span>✅ 완료</span>
                        <span>❌ 미제출</span>
                        <span>🟦 면제</span>
                        <span className="text-slate-600">회색 비대상일</span>
                      </>
                    )}
                  </div>
                </section>

                {/* 6. Daily Reminder */}
                {!data.sharingOnly && <ReminderCard key={`reminder-${participantId}`} participantId={participantId} demo={data.demo} />}
              </div>
            )}

            {tab === "submit" && (
              <section className="surface-card mx-auto max-w-2xl">
                <div className="mb-6 flex items-start justify-between gap-4">
                  <div>
                    <p className="tabular text-sm font-bold text-blue-700">{displayDate(todayKey)} · {selectedParticipant?.name}</p>
                    <h1 className="mt-1 text-2xl font-black">오늘 써본 AI, 링크나 웹페이지로 남겨요</h1>
                    <p className="mt-2 text-[15px] leading-6 text-slate-700">
                      짧은 질문도, 기대와 달랐던 답도 괜찮아요. 직접 써봤다면 충분해요.
                    </p>
                    <p className="mt-2 text-sm font-bold text-slate-600">
                      {data.sharingOnly ? "자율 공유 · 미등록 차감 없음" : "오늘 숙제 제출 마감 23:00"}
                    </p>
                  </div>
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-lime-100 text-lime-800">
                    <Plus size={25} aria-hidden="true" />
                  </span>
                </div>

                {receipt && (
                  <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4" role="status">
                    <strong className="text-[15px] text-emerald-950">
                      {data.sharingOnly ? "프롬프트 공유 완료" : receipt.onTime ? "오늘 숙제 인정 완료" : "링크 공유 완료 · 오늘 숙제 인정에는 미반영"}
                    </strong>
                    <a className="mt-2 block break-all text-sm font-bold text-blue-700 underline" href={receipt.url} target="_blank" rel="noopener noreferrer">
                      등록한 제출물 확인
                    </a>
                    <p className="mt-2 text-[14px] text-slate-700">
                      공유 탭에서 등록 내용을 확인할 수 있어요. 수정·삭제는 등록 당일 23:00까지 가능합니다.
                    </p>
                    <button className="secondary-button mt-3 sm:!w-auto" type="button" onClick={() => setTab("home")}>
                      내 현황 보기 <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <form className="grid gap-5" onSubmit={onSubmit}>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="등록 방식">
                    <button
                      type="button"
                      className={`filter-button flex-1 sm:flex-initial ${submissionKind === "link" ? "filter-active" : ""}`}
                      aria-pressed={submissionKind === "link"}
                      disabled={busy}
                      onClick={() => setSubmissionKind("link")}
                    >
                      링크 등록
                    </button>
                    <button
                      type="button"
                      className={`filter-button flex-1 sm:flex-initial ${submissionKind === "html" ? "filter-active" : ""}`}
                      aria-pressed={submissionKind === "html"}
                      disabled={busy}
                      onClick={() => setSubmissionKind("html")}
                    >
                      HTML 파일 업로드
                    </button>
                  </div>

                  {submissionKind === "html" ? (
                    <HtmlFileInput file={htmlFile} onChange={setHtmlFile} disabled={busy} />
                  ) : (
                    <div className="grid gap-2">
                      <label htmlFor="submission-url" className="text-[15px] font-extrabold">
                        AI 공유 링크 또는 웹사이트 주소 <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="submission-url"
                        className="form-input"
                        name="url"
                        type="url"
                        required
                        maxLength={2048}
                        placeholder="https://내-사이트.netlify.app"
                        aria-invalid={Boolean(submissionUrlError)}
                        aria-describedby={submissionUrlError ? "submission-url-help submission-url-error" : "submission-url-help"}
                        onChange={() => setSubmissionUrlError(null)}
                      />
                      <ShareLinkHelp id="submission-url-help" errorId="submission-url-error" error={submissionUrlError} />
                    </div>
                  )}

                  <Field label="제목" hint="선택사항">
                    <input className="form-input" name="title" maxLength={120} placeholder="예: 회의자료 AI로 요약하기" />
                  </Field>

                  <Field label="간단한 설명" hint="선택사항">
                    <textarea className="form-input min-h-28 resize-y" name="description" maxLength={1000} placeholder="어떻게 활용했는지 간단히 남겨보세요." />
                  </Field>

                  <Field label="수정·삭제 비밀번호" required>
                    <input className="form-input" name="password" type="password" required minLength={4} maxLength={72} autoComplete="new-password" placeholder="4자 이상" />
                  </Field>

                  {/* Public sharing toggle notice with explicit one-line audience explanation */}
                  <div className="visibility-toggle-box">
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2 text-[15px] font-extrabold text-slate-900">
                        <Globe size={18} className="text-blue-700" aria-hidden="true" />
                        공개로 공유하기
                      </span>
                      <span
                        role="switch"
                        aria-checked="true"
                        aria-readonly="true"
                        aria-describedby="visibility-audience-help"
                        className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-3 py-1 text-[13px] font-extrabold text-white"
                      >
                        <span className="size-2.5 rounded-full bg-lime-300" aria-hidden="true" />
                        크루 전체 공개
                      </span>
                    </div>
                    <p id="visibility-audience-help" className="mt-2 text-[14px] font-medium leading-6 text-slate-700">
                      등록한 링크와 설명은 AI 러닝크루 전체 참가자의 공유 피드와 운영진 화면에 공개됩니다.
                    </p>
                  </div>

                  <div className="rounded-2xl bg-blue-50 px-4 py-3 text-[14px] font-semibold leading-6 text-blue-950">
                    <p>{data.sharingOnly ? "※ 자율 공유는 시간에 관계없이 등록할 수 있고, 미등록 차감이 없습니다." : "※ 숙제 제출 인정 마감은 23:00입니다."}</p>
                    <p>※ 수정·삭제는 등록 당일 23:00까지 가능합니다.</p>
                  </div>

                  <button className="primary-button" disabled={busy} type="submit">
                    {busy ? "등록 중..." : submissionKind === "html" ? "HTML 웹페이지 등록하기" : "링크 등록하기"}{" "}
                    <ArrowRight size={19} aria-hidden="true" />
                  </button>
                </form>
              </section>
            )}

            {tab === "feed" && (
              <div className="grid gap-4">
                <section className="surface-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-blue-700">{currentFeedHeader.eyebrow}</p>
                      <h1 className="text-2xl font-black">{currentFeedHeader.heading}</h1>
                    </div>
                  </div>

                  {/* Exclusive 3-tab selector: only the selected tab stays active */}
                  <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="공유 피드 보기 탭">
                    <button
                      role="tab"
                      type="button"
                      aria-selected={feedTab === "all"}
                      className={`filter-button flex-1 sm:flex-initial ${feedTab === "all" ? "filter-active" : ""}`}
                      onClick={() => setFeedTab("all")}
                    >
                      <Link2 size={16} aria-hidden="true" />
                      <span>전체 피드</span>
                    </button>
                    <button
                      role="tab"
                      type="button"
                      aria-selected={feedTab === "featured"}
                      className={`filter-button flex-1 sm:flex-initial ${feedTab === "featured" ? "filter-active" : ""}`}
                      onClick={() => setFeedTab("featured")}
                    >
                      <Star size={16} fill={feedTab === "featured" ? "currentColor" : "none"} aria-hidden="true" />
                      <span>따라 해볼 사례</span>
                    </button>
                    <button
                      role="tab"
                      type="button"
                      aria-selected={feedTab === "saved"}
                      className={`filter-button flex-1 sm:flex-initial ${feedTab === "saved" ? "filter-active" : ""}`}
                      onClick={() => setFeedTab("saved")}
                    >
                      <Bookmark size={16} fill={feedTab === "saved" ? "currentColor" : "none"} aria-hidden="true" />
                      <span>저장한 프롬프트</span>
                      {bookmarks.length > 0 && (
                        <span className="tabular rounded-full bg-blue-100 px-2 py-0.5 text-[13px] font-extrabold text-blue-800">
                          {bookmarks.length}
                        </span>
                      )}
                    </button>
                  </div>

                  {feedTab === "all" && (
                    <div className="mt-4 flex items-center justify-between gap-2">
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="이전 날"
                        title="이전 날"
                        onClick={() => setFeedDate(addDate(feedDate, -1))}
                      >
                        <ChevronLeft size={20} />
                      </button>
                      <input
                        className="date-input"
                        type="date"
                        aria-label="피드 날짜 선택"
                        max={todayKey}
                        value={feedDate}
                        onChange={(event) => {
                          if (event.target.value && event.target.validity.valid) setFeedDate(event.target.value);
                        }}
                      />
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="다음 날"
                        title="다음 날"
                        disabled={feedDate >= todayKey}
                        onClick={() => setFeedDate(addDate(feedDate, 1))}
                      >
                        <ChevronRight size={20} />
                      </button>
                    </div>
                  )}

                  <div className="mt-3">
                    <label className="search-box">
                      <Search size={18} aria-hidden="true" />
                      <input
                        value={search}
                        maxLength={APP_SEARCH_MAX_LENGTH}
                        onChange={(event) => setSearch(event.target.value.slice(0, APP_SEARCH_MAX_LENGTH))}
                        placeholder="제목, 작성자, 메모 검색"
                        aria-label="프롬프트 검색"
                      />
                      {search && (
                        <button
                          type="button"
                          className="inline-grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
                          aria-label="검색어 지우기"
                          title="검색어 지우기"
                          onClick={() => setSearch("")}
                        >
                          <X size={16} />
                        </button>
                      )}
                    </label>
                  </div>
                </section>

                {/* Card-shaped skeleton while loading */}
                {busy && (
                  <div className="grid gap-3" aria-busy="true">
                    <span role="status" className="sr-only">공유 피드를 불러오고 있어요.</span>
                    <FeedCardSkeleton />
                    <FeedCardSkeleton />
                    <FeedCardSkeleton />
                  </div>
                )}

                {/* Unified Empty State: 1-line explanation + next action button matching current tab */}
                {!busy && visibleFeed.length === 0 && (
                  <section className="surface-card py-10 text-center">
                    <Sparkles className="mx-auto text-blue-600" size={30} aria-hidden="true" />
                    {search.trim() ? (
                      <>
                        <p className="mt-3 text-[15px] font-bold text-slate-800">
                          ‘{search.trim()}’에 해당하는 프롬프트가 없어요.
                        </p>
                        <button
                          className="secondary-button mx-auto mt-4 sm:!w-auto"
                          type="button"
                          onClick={() => setSearch("")}
                        >
                          검색어 지우기
                        </button>
                      </>
                    ) : feedTab === "saved" ? (
                      <>
                        <p className="mt-3 text-[15px] font-bold text-slate-800">
                          아직 저장한 프롬프트가 없어요. 마음에 드는 글을 북마크해 모아보세요.
                        </p>
                        <button
                          className="primary-button mx-auto mt-4 sm:!w-auto"
                          type="button"
                          onClick={() => setFeedTab("all")}
                        >
                          피드에서 저장하러 가기 <ArrowRight size={17} aria-hidden="true" />
                        </button>
                      </>
                    ) : feedTab === "featured" ? (
                      <>
                        <p className="mt-3 text-[15px] font-bold text-slate-800">
                          아직 선정된 따라 해볼 사례가 없어요. 전체 피드에서 크루의 기록을 둘러보세요.
                        </p>
                        <button
                          className="primary-button mx-auto mt-4 sm:!w-auto"
                          type="button"
                          onClick={() => setFeedTab("all")}
                        >
                          전체 피드 보러 가기 <ArrowRight size={17} aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="mt-3 text-[15px] font-bold text-slate-800">
                          선택한 날짜에 공유된 프롬프트가 아직 없어요.
                        </p>
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                          <button
                            className="primary-button sm:!w-auto"
                            type="button"
                            onClick={() => setTab("submit")}
                          >
                            첫 숙제 등록하러 가기 <ArrowRight size={17} aria-hidden="true" />
                          </button>
                          {feedDate !== todayKey && (
                            <button
                              className="secondary-button sm:!w-auto"
                              type="button"
                              onClick={() => setFeedDate(todayKey)}
                            >
                              오늘 날짜로 보기
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </section>
                )}

                {!busy &&
                  visibleFeed.map((submission) => {
                    const isSaved = bookmarks.includes(submission.id);
                    const copy = submissionCardCopy(submission);
                    const canEdit =
                      submission.participantId === participantId &&
                      canParticipantEdit(submission.submittedAt, data.now);

                    return (
                      <article className="feed-card" key={submission.id}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="avatar-mini" aria-hidden="true">
                                {submission.participantName.slice(0, 1)}
                              </span>
                              <span className="text-[15px] font-extrabold text-slate-900">
                                {submission.participantName}
                              </span>
                              <span className="tabular text-[13px] font-semibold text-slate-600">
                                {displayDate(kstDateKey(submission.submittedAt))}{" "}
                                {formatKstTime(submission.submittedAt)}
                              </span>
                              {submission.isFeatured && (
                                <span className="featured-badge">✨ 따라 해봐요</span>
                              )}
                            </div>

                            <h2
                              className={`mt-2.5 break-words text-[1.2rem] font-black leading-snug tracking-tight sm:text-[1.25rem] ${
                                copy.isUntitled ? "text-slate-600" : "text-slate-900"
                              }`}
                            >
                              {copy.title}
                            </h2>

                            {copy.body && (
                              <p className="mt-1.5 whitespace-pre-line text-[15px] leading-6 text-slate-700">
                                {copy.body}
                              </p>
                            )}
                          </div>

                          <button
                            className={`bookmark-button ${isSaved ? "bookmark-button-active" : ""}`}
                            type="button"
                            aria-label={isSaved ? "저장 해제" : "프롬프트 저장"}
                            aria-pressed={isSaved}
                            title={isSaved ? "저장 해제" : "프롬프트 저장"}
                            onClick={() => toggleBookmark(submission)}
                          >
                            <Bookmark size={17} fill={isSaved ? "currentColor" : "none"} aria-hidden="true" />
                            <span>{isSaved ? "저장됨" : "저장"}</span>
                          </button>
                        </div>

                        <HtmlSubmissionPreview submission={submission} />
                        <WebsiteSubmissionPreview submission={submission} />

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <a
                            className="link-chip"
                            href={submission.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={submission.htmlFileName ? "HTML 웹페이지 상세 보기" : `${hostLabel(submission.url)} 새 창에서 열기`}
                          >
                            <Link2 size={14} aria-hidden="true" />
                            <span>{submission.htmlFileName ? "HTML 웹페이지" : hostLabel(submission.url)}</span>
                            <ExternalLink size={13} aria-hidden="true" />
                          </a>

                          {canEdit && (
                            <button
                              className="small-action"
                              type="button"
                              title="오늘 등록한 글 수정 또는 삭제"
                              onClick={() => {
                                setEditUrlError(null);
                                setEditHtmlFile(null);
                                setEditing(submission);
                              }}
                            >
                              <Pencil size={15} aria-hidden="true" />
                              <span>수정·삭제</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
              </div>
            )}

            {tab === "growth" && busy && <p role="status">성장 기록을 불러오는 중입니다.</p>}
            {tab === "growth" && !busy && (
              <div className="grid gap-5">
                <section className="growth-hero">
                  <Sparkles size={30} className="shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-bold text-blue-900">{data.challenge.name} · 나의 등록 기록</p>
                    <h1 className="text-2xl font-black">성장 기록</h1>
                    <p className="mt-1 text-sm font-semibold text-blue-950">내가 등록한 AI 활용 기록과 꾸준함을 확인해요.</p>
                  </div>
                </section>

                <section className="surface-card">
                  <div>
                    <p className="text-sm font-bold text-blue-700">{month.replace("-", "년 ")}월 · 비교 없는 개인 기록</p>
                    <h2 className="mt-1 text-xl font-black">{selectedParticipant?.name}님의 성장</h2>
                  </div>
                  {data.sharingOnly ? (
                    <p className="mt-4 text-[15px] leading-7 text-slate-700">
                      이번 달 {data.summary.totalLinks}개의 프롬프트를 공유했어요. 자율 공유는 제출률이나 미제출을 집계하지 않습니다.
                    </p>
                  ) : (
                    <>
                      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <GrowthMetric label="이번 달 제출률" value={completionRate === null ? "집계 전" : `${completionRate}%`} detail="확정 대상일 기준" icon={<CheckCircle2 size={19} aria-hidden="true" />} />
                        <GrowthMetric label="완료한 날" value={`${data.summary.completedDays}일`} detail="이번 달 기록" icon={<CalendarDays size={19} aria-hidden="true" />} />
                        <GrowthMetric label="현재 연속 달성" value={`${data.summary.streak}일`} detail="면제·휴일은 유지" icon={<Flame size={19} aria-hidden="true" />} />
                        <GrowthMetric label="나의 최고 기록" value={`${data.summary.bestStreak}일`} detail="챌린지 시작 이후" icon={<Sparkles size={19} aria-hidden="true" />} />
                      </div>
                      <div className="growth-insight mt-4">
                        {completionRate === null
                          ? "확정된 숙제 대상일이 생기면 이번 달 제출률을 알려드릴게요."
                          : rateChange === null
                            ? "지난달 비교 기록이 아직 없어요. 이번 달의 꾸준함이 새로운 기준이 됩니다."
                            : rateChange > 0
                              ? `지난달보다 제출률이 ${rateChange}%p 높아졌어요. 좋은 흐름을 이어가세요.`
                              : rateChange < 0
                                ? `지난달보다 제출률이 ${Math.abs(rateChange)}%p 낮지만, 오늘의 한 번부터 다시 쌓을 수 있어요.`
                                : "지난달과 같은 제출률을 유지하고 있어요. 꾸준함이 쌓이고 있습니다."}
                      </div>
                    </>
                  )}
                </section>

                {/* Recent 7-Day Submission Bar Chart with Count Numbers Above Bars */}
                <section className="surface-card" aria-label="최근 7일 제출 막대그래프">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-blue-700">최근 7일 흐름</p>
                      <h2 className="mt-0.5 text-xl font-black">최근 7일 제출 수</h2>
                    </div>
                    <span className="tabular rounded-full bg-blue-50 px-3 py-1 text-sm font-extrabold text-blue-800">
                      최근 7일 총 {recent7Total}건
                    </span>
                  </div>

                  <div className="recent-bar-grid mt-5" role="list" aria-label="최근 7일 일별 제출 수">
                    {recent7Days.map((day) => {
                      const heightPct = day.count > 0 ? Math.max(16, Math.round((day.count / recent7Max) * 100)) : 6;
                      return (
                        <div
                          key={day.date}
                          role="listitem"
                          className={`recent-bar-col ${day.isToday ? "recent-bar-col-today" : ""}`}
                          aria-label={`${displayDate(day.date)} (${day.weekday}) 제출 ${day.count}건`}
                        >
                          <span className="recent-bar-count">{day.count}</span>
                          <div className="recent-bar-track" aria-hidden="true">
                            <span
                              className={`recent-bar-fill ${day.count === 0 ? "recent-bar-fill-zero" : ""}`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="recent-bar-date">{day.shortLabel}</span>
                          <span className="recent-bar-day">{day.isToday ? "오늘" : day.weekday}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="surface-card">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-blue-700">최신 등록순</p>
                      <h2 className="mt-1 text-xl font-black">내가 등록한 기록</h2>
                    </div>
                    <span className="tabular rounded-full bg-blue-50 px-3 py-1.5 text-sm font-extrabold text-blue-800">
                      총 {data.personalRecords.length}개
                    </span>
                  </div>

                  {data.personalRecords.length === 0 ? (
                    <div className="py-10 text-center">
                      <Link2 className="mx-auto text-blue-600" size={30} aria-hidden="true" />
                      <p className="mt-3 text-[15px] font-bold text-slate-800">
                        아직 등록한 프롬프트 기록이 없어요. 첫 링크를 남겨보세요.
                      </p>
                      <button
                        className="primary-button mx-auto mt-4 sm:!w-auto"
                        type="button"
                        onClick={() => setTab("submit")}
                      >
                        첫 숙제 등록하러 가기 <ArrowRight size={17} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-3.5">
                      {visibleGrowthRecords.map((submission) => {
                        const copy = submissionCardCopy(submission);
                        return (
                          <article className="feed-card" key={submission.id}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="tabular text-[13px] font-semibold text-slate-600">
                                {displayDate(kstDateKey(submission.submittedAt))}{" "}
                                {formatKstTime(submission.submittedAt)}
                              </span>
                              {submission.isFeatured && (
                                <span className="featured-badge">✨ 따라 해봐요</span>
                              )}
                            </div>
                            <h3
                              className={`mt-2 break-words text-[1.15rem] font-black leading-snug tracking-tight ${
                                copy.isUntitled ? "text-slate-600" : "text-slate-900"
                              }`}
                            >
                              {copy.title}
                            </h3>
                            {copy.body && (
                              <p className="mt-1.5 whitespace-pre-line text-[15px] leading-6 text-slate-700">
                                {copy.body}
                              </p>
                            )}
                            <HtmlSubmissionPreview submission={submission} />
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                              <a className="link-chip" href={submission.url} target="_blank" rel="noopener noreferrer">
                                <Link2 size={14} aria-hidden="true" />
                                <span>{submission.htmlFileName ? "HTML 웹페이지" : hostLabel(submission.url)}</span>
                                <ExternalLink size={13} aria-hidden="true" />
                              </a>
                              {canParticipantEdit(submission.submittedAt, data.now) && (
                                <button
                                  className="small-action"
                                  type="button"
                                  title="오늘 등록한 글 수정 또는 삭제"
                                  onClick={() => {
                                    setEditUrlError(null);
                                    setEditHtmlFile(null);
                                    setEditing(submission);
                                  }}
                                >
                                  <Pencil size={15} aria-hidden="true" />
                                  <span>수정·삭제</span>
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  {growthTotalPages > 1 && (
                    <nav className="pagination-nav mt-6" aria-label="성장 기록 페이지">
                      <button
                        className="page-button"
                        type="button"
                        aria-label="이전 페이지"
                        title="이전 페이지"
                        disabled={currentGrowthPage === 1}
                        onClick={() => setGrowthPage(currentGrowthPage - 1)}
                      >
                        <ChevronLeft size={18} />
                      </button>
                      {growthPaginationItems.map((item) =>
                        typeof item === "number" ? (
                          <button
                            className={`page-button ${item === currentGrowthPage ? "page-button-active" : ""}`}
                            type="button"
                            key={item}
                            aria-label={`${item}페이지`}
                            aria-current={item === currentGrowthPage ? "page" : undefined}
                            onClick={() => setGrowthPage(item)}
                          >
                            {item}
                          </button>
                        ) : (
                          <span className="page-ellipsis" key={item} aria-hidden="true">…</span>
                        ),
                      )}
                      <button
                        className="page-button"
                        type="button"
                        aria-label="다음 페이지"
                        title="다음 페이지"
                        disabled={currentGrowthPage === growthTotalPages}
                        onClick={() => setGrowthPage(currentGrowthPage + 1)}
                      >
                        <ChevronRight size={18} />
                      </button>
                    </nav>
                  )}
                </section>
                <p className="text-center text-sm font-medium leading-6 text-slate-600">
                  이 화면에는 {selectedParticipant?.name}님이 직접 등록한 기록만 표시합니다.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>

      <nav className="mobile-nav" aria-label="주요 메뉴">
        <NavButton active={tab === "home"} icon={<Home size={21} />} label="내 현황" onClick={() => setTab("home")} />
        <NavButton active={tab === "submit"} icon={<Plus size={22} />} label="등록" onClick={() => setTab("submit")} />
        <NavButton active={tab === "feed"} icon={<Link2 size={21} />} label="공유" onClick={() => setTab("feed")} />
        <NavButton
          active={tab === "growth"}
          icon={<Sparkles size={21} />}
          label="성장 기록"
          onClick={() => { setGrowthPage(1); setTab("growth"); }}
        />
      </nav>

      {selectedDay && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setSelectedDay(null)}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label="날짜별 등록 링크"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="icon-button absolute right-4 top-4 !border-0 !bg-slate-100"
              type="button"
              aria-label="닫기"
              title="닫기"
              onClick={() => setSelectedDay(null)}
            >
              <X size={20} />
            </button>
            <p className="tabular text-sm font-bold text-blue-700">{displayDate(selectedDay.date)}</p>
            <h2 className="mt-1 pr-12 text-xl font-black">등록한 링크</h2>
            <p className="mt-1.5 text-sm font-semibold text-slate-600">
              {data.sharingOnly ? "자율 공유 기록" : `상태: ${statusContent[selectedDay.status].title}`}
            </p>
            <div className="mt-5 grid gap-3">
              {selectedDay.submissions.length === 0 && (
                <div className="rounded-2xl bg-slate-50 p-5 text-center">
                  <p className="text-[15px] font-bold text-slate-700">이날 등록한 링크가 아직 없어요.</p>
                  <button
                    type="button"
                    className="secondary-button mx-auto mt-3 sm:!w-auto"
                    onClick={() => {
                      const isTodaySelected = selectedDay.date === todayKey;
                      setSelectedDay(null);
                      if (isTodaySelected) setTab("submit");
                      else {
                        setFeedDate(selectedDay.date);
                        setFeedTab("all");
                        setTab("feed");
                      }
                    }}
                  >
                    {selectedDay.date === todayKey ? "오늘 숙제 등록하러 가기" : "이날 공유 피드 보기"}
                  </button>
                </div>
              )}
              {selectedDay.submissions.map((submission) => {
                const copy = submissionCardCopy(submission);
                return (
                  <a
                    className="participant-button"
                    href={submission.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    key={submission.id}
                  >
                    <Link2 size={18} className="shrink-0 text-blue-600" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{copy.title}</span>
                    <ExternalLink size={16} className="shrink-0 text-slate-600" aria-hidden="true" />
                  </a>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => { if (!busy) setEditing(null); }}>
          <section
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="submission-edit-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="icon-button absolute right-4 top-4 !border-0 !bg-slate-100"
              type="button"
              aria-label="닫기"
              title="닫기"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              <X size={20} />
            </button>
            <p className="tabular text-sm font-bold text-blue-700">{displayDate(kstDateKey(editing.submittedAt))} 등록</p>
            <h2 className="mt-1 pr-12 text-xl font-black" id="submission-edit-title">등록한 제출물 수정</h2>
            <form className="mt-5 grid gap-4" onSubmit={saveEdit}>
              {editing.htmlFileName ? (
                <>
                  <p className="text-sm font-semibold text-slate-700">현재 파일: {editing.htmlFileName}</p>
                  <HtmlFileInput file={editHtmlFile} onChange={setEditHtmlFile} disabled={busy} optional />
                </>
              ) : (
                <div className="grid gap-2">
                  <label htmlFor="edit-url" className="text-[15px] font-extrabold">
                    AI 공유 링크 또는 웹사이트 주소 <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="edit-url"
                    className="form-input"
                    name="url"
                    type="url"
                    required
                    maxLength={2048}
                    defaultValue={editing.url}
                    aria-invalid={Boolean(editUrlError)}
                    aria-describedby={editUrlError ? "edit-url-help edit-url-error" : "edit-url-help"}
                    onChange={() => setEditUrlError(null)}
                  />
                  <ShareLinkHelp id="edit-url-help" errorId="edit-url-error" error={editUrlError} />
                </div>
              )}
              <Field label="제목" hint="선택사항">
                <input className="form-input" name="title" maxLength={120} defaultValue={editing.title ?? ""} />
              </Field>
              <Field label="간단한 설명" hint="선택사항">
                <textarea className="form-input min-h-24 resize-y" name="description" maxLength={1000} defaultValue={editing.description ?? ""} />
              </Field>
              <Field label="수정·삭제 비밀번호" required>
                <input className="form-input" name="password" type="password" required minLength={4} maxLength={72} autoComplete="current-password" placeholder="등록할 때 정한 비밀번호" />
              </Field>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                <button
                  className="action-chip-button action-chip-danger"
                  type="button"
                  disabled={busy}
                  title="제출물 삭제 (확인 후 삭제)"
                  onClick={(event) => {
                    const form = event.currentTarget.closest("form");
                    const password = form?.querySelector<HTMLInputElement>("input[name=password]")?.value ?? "";
                    if (password.length < 4) {
                      setToast("삭제하려면 비밀번호를 먼저 입력해주세요.");
                      return;
                    }
                    void removeEdit(password);
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>삭제</span>
                </button>
                <div className="flex gap-2">
                  <button className="filter-button flex-1 sm:flex-initial" type="button" disabled={busy} onClick={() => setEditing(null)}>
                    취소
                  </button>
                  <button className="primary-button flex-1 sm:!w-auto" type="submit" disabled={busy}>
                    {busy ? "처리 중..." : "저장"}
                  </button>
                </div>
              </div>
            </form>
            <p className="mt-3 text-[13px] font-medium leading-5 text-slate-600">
              수정·삭제는 등록 당일 23:00까지 가능합니다.
            </p>
          </section>
        </div>
      )}

      {(toast || refreshError) && (
        <div className="toast" role="status" aria-live="polite">
          <span className="min-w-0 flex-1">{toast || refreshError}</span>
          {!toast && refreshError && (
            <button
              type="button"
              disabled={busy}
              className="shrink-0 px-2 font-bold underline"
              onClick={() => setRefreshAttempt((value) => value + 1)}
            >
              {busy ? "불러오는 중" : "다시 시도"}
            </button>
          )}
          <button
            type="button"
            aria-label="알림 닫기"
            title="알림 닫기"
            onClick={() => { setToast(""); setRefreshError(""); }}
          >
            <X size={18} />
          </button>
        </div>
      )}
    </main>
  );
}

function PenaltyNotice({ notice, now }: { notice: AppData["penaltyNotice"]; now: string }) {
  if (!notice || notice.phase === "running") return null;
  const amount = new Intl.NumberFormat("ko-KR").format(notice.dailyAmount);
  const startLabel = displayDate(notice.startDate);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(`${notice.startDate}T00:00:00Z`).getUTCDay()];
  const daysLeft = notice.daysUntilStart || daysUntil(kstDateKey(now), notice.startDate);
  if (notice.phase === "first_day") {
    return (
      <article className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-5" role="status">
        <p className="text-sm font-black text-amber-800">오늘부터 시작이에요</p>
        <h2 className="mt-1 text-xl font-black text-amber-950">지금부터 미제출은 하루 {amount}원이 차감돼요</h2>
        <p className="mt-2 text-[14px] font-semibold leading-6 text-amber-950">
          평일 23:00까지 오늘 써본 AI 링크를 남겨주세요. 주말과 휴일, 면제일은 차감하지 않아요.
        </p>
      </article>
    );
  }
  return (
    <article className="rounded-3xl border-2 border-blue-200 bg-blue-50 p-5" role="status">
      <p className="text-sm font-black text-blue-800">시작까지 {daysLeft}일</p>
      <h2 className="mt-1 text-xl font-black text-blue-950">{startLabel}({weekday})부터 시작해요</h2>
      <p className="mt-2 text-[14px] font-semibold leading-6 text-blue-950">
        그날부터 평일 23:00까지 미제출이면 하루 {amount}원이 차감돼요. 지금은 연습 기간이니 미리 링크를 남겨보셔도 좋아요.
      </p>
    </article>
  );
}

function BrandHeader({
  demo,
  participantName,
  onChangeParticipant,
}: {
  demo: boolean;
  participantName?: string;
  onChangeParticipant?: () => void;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-3">
        <span className="brand-mark" aria-hidden="true">AI</span>
        <div>
          <p className="text-sm font-bold text-blue-700">부산 동구</p>
          <p className="text-xl font-extrabold tracking-tight text-slate-900">AI 러닝크루</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {demo && (
          <span className="hidden rounded-full bg-amber-100 px-3 py-1.5 text-[13px] font-extrabold text-amber-900 sm:inline">
            체험 데이터
          </span>
        )}
        {participantName && (
          <button
            className="user-chip"
            type="button"
            title="참가자 이름 변경"
            onClick={onChangeParticipant}
          >
            <UserRound size={17} aria-hidden="true" />
            <span>{participantName}</span>
            <LogOut size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}

function ChallengeCard({ data, progress, compact = false }: { data: AppData; progress: number; compact?: boolean }) {
  if (data.sharingOnly) {
    const group = data.participantGroups.find((item) => item.members.some((member) => member.id === data.selectedParticipant?.id));
    return (
      <section className={`challenge-card ${compact ? "p-5" : ""}`}>
        <p className="text-sm font-semibold text-white/95">AI 러닝크루</p>
        <h2 className="mt-2 text-2xl font-extrabold">{group?.name} 자율 공유</h2>
        <p className="mt-2 text-sm text-white/95">원하는 날 자유롭게 · 미등록 차감 없음</p>
      </section>
    );
  }
  return (
    <section className={`challenge-card ${compact ? "p-5" : ""}`}>
      <p className="text-sm font-semibold text-white/95">현재 챌린지</p>
      <div className={`mt-2 flex ${compact ? "flex-col items-start gap-4" : "items-end justify-between gap-4"}`}>
        <div>
          <h2 className={compact ? "text-xl font-extrabold" : "text-2xl font-extrabold"}>{data.challenge?.name}</h2>
          <p className="tabular mt-1 text-sm font-medium text-white/95">
            {data.challenge?.startDate.replaceAll("-", ".")} ~ {data.challenge?.endDate.replaceAll("-", ".")}
          </p>
        </div>
        <div className="progress-ring" aria-label={`챌린지 진행률 ${progress}퍼센트`}>{progress}%</div>
      </div>
    </section>
  );
}

function DesktopNav({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="mt-4 grid gap-1 rounded-3xl border border-slate-200 bg-white/95 p-2 shadow-sm" aria-label="주요 메뉴">
      <NavButton active={tab === "home"} icon={<Home size={19} />} label="내 현황" onClick={() => onChange("home")} />
      <NavButton active={tab === "submit"} icon={<Plus size={20} />} label="숙제 등록" onClick={() => onChange("submit")} />
      <NavButton active={tab === "feed"} icon={<Link2 size={19} />} label="공유 피드" onClick={() => onChange("feed")} />
      <NavButton active={tab === "growth"} icon={<Sparkles size={19} />} label="성장 기록" onClick={() => onChange("growth")} />
      <Link className="nav-button mt-2 border-t border-slate-200 pt-3" href="/admin">
        <ShieldCheck size={19} aria-hidden="true" />
        <span>관리자</span>
      </Link>
    </nav>
  );
}

function NavButton({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      className={`nav-button ${active ? "nav-active" : ""}`}
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function StatCard({ label, value, suffix, icon }: { label: string; value: number; suffix: string; icon: React.ReactNode }) {
  return (
    <article className="stat-card-static">
      <span className="text-blue-700">{icon}</span>
      <p className="mt-2.5 text-[14px] font-bold text-slate-600">{label}</p>
      <p className="tabular mt-1 text-2xl font-black text-slate-900">
        {value}
        <span className="ml-1 text-[14px] font-bold text-slate-600">{suffix}</span>
      </p>
    </article>
  );
}

function InteractiveStatCard({
  label,
  value,
  suffix,
  hint,
  icon,
  onClick,
}: {
  label: string;
  value: number;
  suffix: string;
  hint: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="stat-card-interactive" onClick={onClick} title={`${label} 자세히 보기`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-blue-700">{icon}</span>
        <span className="inline-flex items-center gap-0.5 text-[13px] font-extrabold text-blue-700">
          {hint}
          <ChevronRight size={15} aria-hidden="true" />
        </span>
      </div>
      <div className="mt-2.5">
        <p className="text-[14px] font-bold text-slate-600">{label}</p>
        <p className="tabular mt-1 text-2xl font-black text-slate-900">
          {value}
          <span className="ml-1 text-[14px] font-bold text-slate-600">{suffix}</span>
        </p>
      </div>
    </button>
  );
}

function GrowthMetric({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: React.ReactNode }) {
  return (
    <article className="stat-card-static">
      <span className="text-blue-700">{icon}</span>
      <p className="mt-2.5 text-[14px] font-bold text-slate-700">{label}</p>
      <p className="tabular mt-1 text-xl font-black text-slate-900">{value}</p>
      <p className="mt-1 text-[13px] font-semibold text-slate-600">{detail}</p>
    </article>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="grid gap-2">
      <span className="flex items-center gap-2 text-[15px] font-extrabold text-slate-900">
        {label}
        {required && <span className="text-red-600">*</span>}
        {hint && <span className="text-[13px] font-semibold text-slate-600">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
