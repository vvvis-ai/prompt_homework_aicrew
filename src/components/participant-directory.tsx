"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, UserRound } from "lucide-react";
import type { ParticipantGroup } from "@/lib/types";

export function ParticipantDirectory({
  groups,
  onChoose,
}: {
  groups: ParticipantGroup[];
  onChoose: (id: string) => void;
}) {
  const [groupId, setGroupId] = useState<string | null>(null);
  const selected =
    groups.find((group) => group.id === groupId) ??
    groups.find((group) => group.isActive) ??
    groups[0];

  return (
    <section className="surface-card">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-blue-100 text-blue-700">
          <UserRound size={23} aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm font-bold text-slate-600">AI 러닝크루 멤버</p>
          <h2 className="text-xl font-extrabold">내 이름을 선택해주세요</h2>
        </div>
      </div>

      <div className="mt-5 flex gap-2" role="tablist" aria-label="참가 기수">
        {groups.map((group, index) => (
          <button
            key={group.id}
            id={`crew-tab-${group.id}`}
            role="tab"
            type="button"
            aria-selected={selected?.id === group.id}
            aria-controls={`crew-panel-${group.id}`}
            tabIndex={selected?.id === group.id ? 0 : -1}
            className={`filter-button flex-1 justify-center ${
              selected?.id === group.id ? "!border-blue-600 !bg-blue-600 !text-white" : ""
            }`}
            onClick={() => setGroupId(group.id)}
            onKeyDown={(event) => {
              let next = index;
              if (event.key === "ArrowRight") next = (index + 1) % groups.length;
              else if (event.key === "ArrowLeft") next = (index + groups.length - 1) % groups.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = groups.length - 1;
              else return;
              event.preventDefault();
              setGroupId(groups[next].id);
              document.getElementById(`crew-tab-${groups[next].id}`)?.focus();
            }}
          >
            <span>{group.name}</span>
            <span className="tabular text-[13px] opacity-90">{group.members.length}명</span>
          </button>
        ))}
      </div>

      {selected && (
        <div id={`crew-panel-${selected.id}`} role="tabpanel" aria-labelledby={`crew-tab-${selected.id}`} className="mt-4">
          {!selected.isActive && (
            <p className="mb-4 text-[14px] font-medium text-slate-700">
              {selected.name}도 이름을 선택해 프롬프트를 자율적으로 공유할 수 있어요. 미등록에 따른 금액 차감은 없습니다.
            </p>
          )}
          <ul className="grid grid-cols-2 gap-2 sm:gap-3">
            {selected.members.map((person) => {
              const content = (
                <>
                  <span className="avatar !hidden shrink-0 @min-[11rem]:!grid @min-[11rem]:!size-9" aria-hidden="true">
                    {person.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block break-words text-[15px] font-extrabold text-slate-900">
                      {person.name}
                    </span>
                    {person.affiliation && (
                      <span
                        className="mt-0.5 block truncate text-[13px] font-medium text-slate-600"
                        title={person.affiliation}
                      >
                        {person.affiliation}
                      </span>
                    )}
                  </span>
                  {person.selectable && (
                    <ArrowRight className="hidden shrink-0 text-blue-700 @min-[12.5rem]:block" size={16} aria-hidden="true" />
                  )}
                </>
              );
              return (
                <li className="@container min-w-0" key={person.id}>
                  {person.selectable ? (
                    <button
                      className="participant-button h-full !gap-2 !px-3 !py-3"
                      type="button"
                      onClick={() => onChoose(person.id)}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex h-full min-h-16 items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                      {content}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {selected.members.length === 0 && (
            <div className="rounded-2xl bg-slate-50 px-4 py-8 text-center">
              <p className="text-[15px] font-bold text-slate-700">
                이 기수에 등록된 멤버가 아직 없어요.
              </p>
              {groups.length > 1 ? (
                <button
                  type="button"
                  className="secondary-button mx-auto mt-3 sm:!w-auto"
                  onClick={() => {
                    const other = groups.find((group) => group.id !== selected.id);
                    if (other) setGroupId(other.id);
                  }}
                >
                  다른 기수 멤버 보기
                </button>
              ) : (
                <Link className="secondary-button mx-auto mt-3 sm:!w-auto" href="/admin">
                  관리자 화면에서 등록하기
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
