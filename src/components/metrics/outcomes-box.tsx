"use client";

import { guardAction } from "@/lib/client-errors";
import { useActionState, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { saveOutcome, type OutcomeState } from "@/lib/metrics/actions";
import { deleteApiOutcomes } from "@/lib/outcomes/actions";
import type { OutcomeApiType } from "@/lib/outcomes/api-rules";
import { OUTCOME_ACTIONS, type DesiredAction, type OutcomeAction } from "@/lib/projects/product-types";

// 記録するときの短い名前
const OUTCOME_LABEL: Record<OutcomeAction, string> = { purchase: "買ってもらった", signup: "申し込み・会員登録", booking: "予約", inquiry: "問い合わせ", visit: "来店" };

// API で届いた種類の名前（signup は手で記録するときと同じ名前）
const API_LABEL: Record<OutcomeApiType, string> = { signup: OUTCOME_LABEL.signup, subscribe: "有料の会員になった" };

// 成果（決定 D34。project_outcomes_daily と、成果を受け取る API の outcome_events_daily）。日・種類・数を選んで手で入れる。目標の成果を先に並べる。
// API で届いたことがある種類は「自動」とし、手では選べない（種類ごとにどちらか一方だけを数える。docs/design/outcome-api.md の 5.2）
export function OutcomesBox({
  projectId,
  rows,
  total,
  goal,
  today,
  auto,
  apiHref,
}: {
  projectId: string;
  // 記録した日ごとの合計（新しい順に 5 日まで出す）
  rows: { day: string; value: number }[];
  // 選んだ期間の合計
  total: number;
  goal: DesiredAction | null;
  today: string;
  // API で届いたことがある種類と、選んだ期間の数
  auto: { type: OutcomeApiType; total: number }[];
  // 成果を自動で記録する画面
  apiHref: string;
}) {
  const [state, action, pending] = useActionState<OutcomeState, FormData>(guardAction(saveOutcome.bind(null, projectId), (m) => ({ error: m })), {});
  const autoTypes = new Set<string>(auto.map((a) => a.type));
  // 自動の種類は、選べない行として最後に並べる
  const order = [...OUTCOME_ACTIONS].sort((a, b) => Number(autoTypes.has(a)) - Number(autoTypes.has(b)) || (a === goal ? -1 : b === goal ? 1 : 0));
  const recent = [...rows].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 5);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        合計 <b className="num text-[20px]">{total.toLocaleString("ja-JP")}</b> 件
      </p>
      {auto.length > 0 && (
        <ul className="flex flex-col gap-2">
          {auto.map((a) => (
            <AutoRow key={a.type} projectId={projectId} type={a.type} total={a.total} />
          ))}
        </ul>
      )}
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted">
          日
          <input type="date" name="day" defaultValue={today} max={today} required className="h-10 rounded-md border border-input bg-surface px-2 text-sm text-fg" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          成果
          <select name="action" defaultValue={order[0]} className="h-10 rounded-md border border-input bg-surface px-2 text-sm text-fg">
            {order.map((a) => (
              <option key={a} value={a} disabled={autoTypes.has(a)}>
                {autoTypes.has(a) ? `${OUTCOME_LABEL[a]} ─ 自動で記録しています` : OUTCOME_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          数
          <input type="number" name="count" min={0} max={100000} required inputMode="numeric" className="num h-10 w-24 rounded-md border border-input bg-surface px-2 text-sm text-fg" />
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "記録しています…" : "記録する"}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-success">記録しました。</p>}
      {recent.length > 0 && (
        <ul className="num text-xs text-muted">
          <li className="font-bold">日ごとの合計</li>
          {recent.map((r) => (
            <li key={r.day}>
              {Number(r.day.slice(5, 7))}/{Number(r.day.slice(8))} {r.value.toLocaleString("ja-JP")} 件
            </li>
          ))}
        </ul>
      )}
      <div>
        <ButtonLink href={apiHref} variant="secondary" size="sm">
          成果を自動で記録する →
        </ButtonLink>
      </div>
    </div>
  );
}

// API で届いた種類の行。削除すると、その種類はまた手で記録できる（試しに送った分を消せるように。2026-12-06 PM の指示）
function AutoRow({ projectId, type, total }: { projectId: string; type: OutcomeApiType; total: number }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const name = API_LABEL[type];
  return (
    <li className="flex flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{name}</span>
        <span className="rounded-sm border border-line px-1.5 text-[11px] text-muted">自動</span>
        <span className="num">{total.toLocaleString("ja-JP")} 件</span>
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setOpen(true)}>
          届いた数を削除する
        </Button>
      </div>
      {type === "subscribe" && <p className="text-xs text-muted">有料の会員は、合計には入れません。</p>}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={open}
        title={`「${name}」の届いた数を削除しますか？`}
        confirmLabel="削除する"
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          start(async () => {
            const r = await deleteApiOutcomes(projectId, type);
            setError(r.error ?? null);
          });
        }}
      >
        <p>自動で届いた「{name}」の数を、すべて削除します。</p>
        {type === "signup" ? (
          <>
            <p>削除すると、「{name}」の数を自分で入れられるようになります。</p>
            <p>前に手で入れた数があれば、合計に戻ります。</p>
          </>
        ) : (
          <p>削除すると、有料の会員の数は出なくなります。</p>
        )}
        <p>自分のサイトから送り続けると、次に届いた分からまた数えます。</p>
        <p>送るのを止めるときは、削除の前にキーを使えなくしてください。</p>
      </ConfirmDialog>
    </li>
  );
}
