"use client";

import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { useState } from "react";
import { StatusMark } from "@/components/ui/marks";
import type { WeekBand } from "@/lib/calendar/roadmap-view";
import { MARK, PLANNED_CARD, PLANNED_TEXT, type CalendarStatus, type MonthDay } from "./month-types";
import { TodoButton, WeekBandView } from "./roadmap-band";

const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];
const MAX_DOTS = 3;

// スマホの月の表示: マスには日付と印（点）だけを出し、押した日の投稿を下に並べる（マスが小さく、文字を入れると読めないため）。
// ロードマップのタスクと週の目標は、押した日の週の帯として下に出す。予定日のあるタスクは、マスに四角の印、下の一覧の先頭に出す
export function MonthMobile({ days, base, initial, bands, today }: { days: MonthDay[]; base: string; initial: string; bands: (WeekBand | undefined)[]; today: string }) {
  const [selected, setSelected] = useState(initial);
  const day = days.find((d) => d.ymd === selected) ?? days[0];
  const rest = day.count - day.items.length;
  const [m, d] = [Number(day.ymd.slice(5, 7)), day.day];
  const weekday = WEEKDAYS[days.indexOf(day) % 7];
  const band = bands[Math.floor(days.indexOf(day) / 7)];

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="grid grid-cols-7 border-b border-line">
          {WEEKDAYS.map((w) => (
            <div key={w} className="py-1 text-center text-[11px] text-muted">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((c, i) => {
            const isSelected = c.ymd === day.ymd;
            return (
              <button
                key={c.ymd}
                type="button"
                onClick={() => setSelected(c.ymd)}
                aria-pressed={isSelected}
                aria-label={`${Number(c.ymd.slice(5, 7))} 月 ${c.day} 日${c.isToday ? "（今日）" : ""}、投稿 ${c.count} 本`}
                className={`flex h-14 min-w-0 flex-col items-center gap-1 pt-1.5 ${i % 7 < 6 ? "border-r" : ""} ${i < 35 ? "border-b" : ""} border-line ${
                  isSelected ? "bg-primary-soft" : ""
                }`}
              >
                <span
                  className={`grid size-6 place-items-center rounded-full text-xs ${
                    c.isToday ? "bg-primary font-bold text-on-primary" : c.inMonth ? "text-fg" : "text-muted opacity-60"
                  } ${isSelected && !c.isToday ? "font-bold text-primary" : ""}`}
                >
                  {c.day}
                </span>
                <span className="flex h-2 items-center gap-0.5" aria-hidden>
                  {c.items.slice(0, MAX_DOTS).map((it) => (
                    <Dot key={it.id} status={it.status} />
                  ))}
                  {c.count > MAX_DOTS && <span className="text-[10px] leading-none text-muted">+</span>}
                  {c.todos.length > 0 && <span className="size-1.5 rounded-[1px] border border-primary bg-primary-soft" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-hidden>
        {days.some((c) => c.todos.length > 0) && (
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-[1px] border border-primary bg-primary-soft" />
            タスク
          </span>
        )}
        {legendStatuses(days).map((s) => (
          <span key={s} className="inline-flex items-center gap-1">
            <Dot status={s} />
            {MARK[s].label}
          </span>
        ))}
      </div>

      {band && (band.todos.length > 0 || band.goals.length > 0) && (
        <div className="overflow-hidden rounded-lg border border-border">
          <WeekBandView band={band} base={base} today={today} />
        </div>
      )}

      <section className="flex flex-col gap-1.5" aria-live="polite">
        <h2 className={`text-xs font-bold ${day.isToday ? "text-primary" : "text-muted"}`}>
          {m}/{d}（{weekday}）{day.isToday && " 今日"}
        </h2>
        {day.todos.map((t) => (
          <TodoButton key={t.id} todo={t} base={base} variant="list" />
        ))}
        {day.items.map((it) => (
          <Link
            key={it.id}
            href={it.href}
            className={`flex flex-col gap-1.5 rounded-lg px-3.5 py-3 hover:no-underline ${it.status === "planned" ? PLANNED_CARD : "border border-border bg-surface"}`}
          >
            <span className="flex justify-between gap-2 text-xs">
              <span className="text-muted">
                {it.time} ・ {it.sns}
              </span>
              {it.status === "planned" ? <span className={`text-sm whitespace-nowrap ${PLANNED_TEXT}`}>{MARK.planned.label}</span> : <StatusMark status={it.status} />}
            </span>
            <span className="text-[14px]">
              {it.auto && (
                <span aria-hidden className={`mr-1 ${it.status === "planned" ? PLANNED_TEXT : "text-primary"}`}>
                  ↻
                </span>
              )}
              {it.auto && <span className="sr-only">自動投稿・</span>}
              {it.status !== "planned" && it.statusLabel && `${it.statusLabel} `}
              {it.title}
            </span>
            {it.warning && <span className="text-xs font-semibold text-signal">{it.warning}</span>}
          </Link>
        ))}
        {rest > 0 && (
          <ButtonLink href={`${base}/calendar?view=week&week=${day.ymd}`} variant="secondary" size="sm" className="self-start">
            ほか {rest} 本を週の表示で見る
          </ButtonLink>
        )}
        <Link
          href={`${base}/compose?date=${day.ymd}`}
          className="rounded-lg border-[1.5px] border-dashed border-border px-3.5 py-3 text-sm text-muted hover:no-underline"
        >
          {day.count === 0 ? "空いています ・ " : ""}＋ この日の投稿をつくる
        </Link>
      </section>
    </div>
  );
}

// 凡例に出す印。失敗と自動でつくって送る投稿は、その月にあるときだけ
function legendStatuses(days: MonthDay[]): CalendarStatus[] {
  const has = (s: CalendarStatus) => days.some((c) => c.items.some((it) => it.status === s));
  return ["scheduled", "posted", "draft", ...(has("failed") ? (["failed"] as const) : []), ...(has("planned") ? (["planned"] as const) : [])];
}

// 印の点。失敗は、ダークで予約の点と色が近いので、点ではなく「!」で出す。自動でつくって送る投稿は情報の色の「↻」（予約の点と紛れないよう、字で出す）
function Dot({ status }: { status: CalendarStatus }) {
  if (status === "failed") return <span className="text-[10px] leading-none font-bold text-danger">!</span>;
  if (status === "planned") return <span className={`text-[10px] leading-none font-bold ${PLANNED_TEXT}`}>↻</span>;
  return <span className={`size-1.5 rounded-full ${MARK[status].dot}`} />;
}
