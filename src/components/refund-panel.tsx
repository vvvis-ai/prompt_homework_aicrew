"use client";

import { useState } from "react";
import { CheckCircle2, Download, Search, Wallet } from "lucide-react";
import type { AdminData, AdminParticipant } from "@/lib/types";
import { kstDateKey, isWeekend } from "@/lib/time";

const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const pending = (p: AdminParticipant) => p.refundedAmount === null && p.paidAmount > 0;
const due = (p: AdminParticipant) => Math.max(0, p.expectedRefund);

export function ScheduleCheck({ data }: { data: AdminData }) {
  const c = data.challenge;
  if (!c?.isActive) return null;
  const today = kstDateKey();
  const year = today.slice(0, 4);
  const missing = [["01-01","신정"],["03-01","삼일절"],["05-05","어린이날"],["06-06","현충일"],
    ["08-15","광복절"],["10-03","개천절"],["10-09","한글날"],["12-25","성탄절"]]
    .map(([day, name]) => ({ date: year + "-" + day, name }))
    .filter(({ date }) => date >= today && date >= c.startDate && date <= c.endDate &&
      !isWeekend(date) && !data.excludedDates.some(d => d.date === date));
  const days = (Date.parse(c.endDate) - Date.parse(today)) / 86400000;
  if (days > 30 && !missing.length) return null;
  return <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
    <div><h2 className="font-black">기수 일정 확인</h2>
      {days <= 30 && <p className="mt-1">{c.endDate} 종료{days < 0 ? " · 지금은 자율 공유만 가능합니다." : " · 다음 날부터 자율 공유로 전환됩니다."}</p>}
      {missing.length > 0 && <p className="mt-1">제외일에 없는 고정 공휴일 · {missing.map(d => d.date.slice(5) + " " + d.name).join(", ")}</p>}
    </div>
  </section>;
}

type Props = {
  data: AdminData;
  busy: boolean;
  mutate: (path: string, method: "POST", body: unknown, success: string) => Promise<boolean>;
};

export function RefundPanel({ data, busy, mutate }: Props) {
  const [filter, setFilter] = useState("전체");
  const [search, setSearch] = useState("");
  const [selected, select] = useState("");
  const c = data.challenge;
  if (!c) return <p>기수를 선택해 주세요.</p>;
  const people = data.participants;
  const waiting = people.filter(pending);
  const done = people.filter(p => p.refundedAmount !== null);
  const sum = (fn: (p: AdminParticipant) => number) => people.reduce((total, p) => total + fn(p), 0);
  const total = waiting.length + done.length;
  const stats = [
    ["납부 총액", sum(p => p.paidAmount)],
    ["누적 차감액", sum(p => p.penaltyAmount)],
    ["실제 반환액", sum(p => p.refundedAmount ?? 0)],
  ] as const;
  const groups = { 전체: people, "반환 대기": waiting, "반환 완료": done, 미납: people.filter(p => !pending(p) && p.refundedAmount === null) };
  const visible = groups[filter as keyof typeof groups].filter(p => (p.name + " " + p.affiliation).toLowerCase().includes(search.trim().toLowerCase()));
  const exportUrl = "/api/admin/export?challengeId=" + c.id + "&month=" + data.month;
  return <section className="grid min-w-0 gap-5 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-2xl font-black tracking-tight">예치금 반환</h2>
        <p className="mt-1 text-sm text-slate-600">기수 전체 누적 · {c.startDate} ~ {c.endDate}</p></div>
      <a className="filter-button !bg-white" href={exportUrl + "&format=xlsx"}><Download size={16}/> 엑셀 받기</a>
    </header>
    <div className="grid gap-3 xl:grid-cols-[2fr_3fr]">
      <div className="rounded-3xl bg-blue-700 p-6 text-white shadow-sm">
        <div className="flex items-center gap-2 text-sm font-bold"><Wallet size={18}/>남은 반환 예정액</div>
        <p className="my-3 text-3xl font-black tabular-nums">{won(sum(p => pending(p) ? due(p) : 0))}</p>
        <div className="mb-2 h-2 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-cyan-200" style={{ width: (total ? done.length / total * 100 : 0) + "%" }}/></div>
        <div className="flex justify-between text-xs font-bold"><span>반환 완료 {done.length} / {total}명</span><span>대기 {waiting.length}명</span></div>
      </div>
      <div className="surface-card grid content-center gap-3 sm:grid-cols-3 sm:divide-x sm:divide-slate-200">
        {stats.map(([label, value]) => <div key={label} className="flex justify-between sm:grid sm:gap-2 sm:px-2">
          <span className="text-sm font-bold text-slate-500">{label}</span><strong className="text-lg tabular-nums">{won(value)}</strong>
        </div>)}
      </div>
    </div>
    <div className="surface-card min-w-0 !p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex flex-wrap gap-1">{Object.entries(groups).map(([label, list]) =>
          <button key={label} aria-pressed={label === filter} onClick={() => { setFilter(label); select(""); }}
            className={"rounded-xl px-3 py-2 text-sm font-bold " + (label === filter ? "bg-blue-100 text-blue-800" : "text-slate-600 hover:bg-slate-100")}>{label} {list.length}</button>)}</div>
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-500"><Search size={16}/>
          <input aria-label="이름 또는 소속 검색" placeholder="이름 또는 소속 검색" value={search} onChange={e => { setSearch(e.target.value); select(""); }} className="w-32 text-slate-900"/></label>
      </div>
      <p className="px-5 pb-4 text-sm text-slate-600">실제 송금 후 기록해 주세요. 이 화면에서 돈이 이체되지는 않습니다. 기수 종료 전에는 예정액이 달라질 수 있습니다.</p>
      {!visible.length && <p className="p-8 text-center text-sm">해당 참가자가 없습니다.</p>}
      {visible.map(p => <article key={p.id} className="border-t border-slate-100 px-5 py-4">
        <div className="grid grid-cols-2 items-center gap-3 md:grid-cols-[1.25fr_1fr_1fr_1fr_1.4fr]">
          <div className="min-w-0"><strong>{p.name}</strong><p className="truncate text-xs text-slate-500">{p.affiliation}</p>
            {p.paymentStatus === "unconfirmed" && <span className="text-xs text-amber-800">납부 확인 필요</span>}</div>
          <div className="text-right md:order-last">
            {p.refundedAmount !== null ? <>
              <span className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700"><CheckCircle2 size={15}/>반환 완료</span>
              <p className="text-xs text-slate-500">{[p.refundedOn, p.refundedBy].filter(Boolean).join(" · ")}</p>
            </> : pending(p) ? <button className="filter-button !text-blue-700" disabled={busy} onClick={() => select(selected === p.id ? "" : p.id)}>{selected === p.id ? "닫기" : "반환 기록"}</button> : "미납"}
          </div>
          <Amount label="납부액" value={p.paidAmount}/><Amount label="누적 차감" value={p.penaltyAmount}/>
          <div className="col-span-2 md:col-span-1"><Amount label={p.refundedAmount !== null ? "실제 반환액" : "반환 예정액"} value={p.refundedAmount ?? due(p)}/>
            {p.expectedRefund < 0 && <small className="text-amber-800">납부액 초과 차감 {won(-p.expectedRefund)}</small>}
            {p.refundedAmount !== null && p.refundedAmount !== due(p) && <small className="text-amber-800">현재 예정액 {won(due(p))}</small>}</div>
        </div>
        {selected === p.id && pending(p) && <form className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl bg-blue-50 p-4 text-sm font-bold" onSubmit={async e => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const amount = Number(fields.get("amount"));
          const date = String(fields.get("date"));
          const note = amount === due(p) ? "" : "예정액과 다릅니다. ";
          if (!window.confirm(note + p.name + "님에게 " + date + "에 " + won(amount) + "을 반환한 것으로 기록할까요? 저장 후 화면에서 수정할 수 없습니다.")) return;
          if (await mutate("/api/admin/participants/" + p.id + "/refund", "POST", { challengeId: c.id, paidAmount: p.paidAmount, amount, date }, "반환 내역을 기록했습니다.")) select("");
        }}>
          <label>실제 반환액 (원)<input className="form-input mt-1" type="number" name="amount" min={0} max={p.paidAmount} required defaultValue={due(p)}/></label>
          <label>반환일<input className="form-input mt-1" type="date" name="date" min={p.paidAt ?? undefined} max={kstDateKey()} required defaultValue={kstDateKey()}/></label>
          <button disabled={busy} className="primary-button sm:!w-auto">반환 완료 기록</button>
        </form>}
      </article>)}
    </div>
  </section>;
}

function Amount({ label, value }: { label: string; value: number }) {
  return <div><p className="text-xs font-semibold text-slate-500">{label}</p><p className="font-bold tabular-nums">{won(value)}</p></div>;
}
