import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { IssueKeyForm, RevokeKeyButton } from "@/components/outcomes/outcome-api-forms";
import { ButtonLink } from "@/components/ui/button";
import { DisclosureBox } from "@/components/ui/disclosure";
import { PageHeader } from "@/components/ui/page-header";
import { OUTCOME_API_LIMITS } from "@/lib/outcomes/api-rules";
import { getProject } from "@/lib/projects/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "成果を自動で記録する" };

// 成果を自動で記録する（docs/design/outcome-api.md の 5.1。分析の「成果」から開く）。
// キーを作る・使えなくする、送り方の例、今日と直近 7 日の受けた数・断った数。キーの全文は作った直後に 1 回だけ出す

type UsagePart = { accepted: number; duplicate: number; rejected: Record<string, number> };
type Usage = { today: UsagePart; week: UsagePart } | null;

const REJECT_LABEL: Record<string, string> = { invalid: "形が違うので断った数", rate_limited: "送れる回数をこえて断った数", global_limit: "yabumi を使う人みんなの上限で断った数" };

const ymd = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).format(new Date(iso));
const ymdhm = (iso: string) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-5 py-4 max-sm:px-4">
      <h2 className="text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-md bg-surface2 px-3 py-2 font-mono text-[12px] leading-[1.6] text-fg">{children}</pre>;
}

export default async function OutcomeApiPage(props: PageProps<"/projects/[id]/outcome-api">) {
  const { id } = await props.params;
  const project = await getProject(id);
  if (!project) notFound();
  const supabase = await createClient();
  const [{ data: keys, error }, { data: usage }] = await Promise.all([
    supabase.from("outcome_api_keys").select("id, prefix, label, created_at, last_used_at").eq("project_id", project.id).is("revoked_at", null).order("created_at"),
    supabase.rpc("outcome_api_usage_summary", { p_project_id: project.id }),
  ]);
  if (error) throw error;
  const u = usage as Usage;
  const active = keys ?? [];
  const appUrl = (process.env.APP_URL ?? "https://yabumi.app").replace(/\/$/, "");
  const endpoint = `${appUrl}/api/outcomes/v1/events`;

  const curl = `curl -X POST "${endpoint}" \\
  -H "Authorization: Bearer $YABUMI_OUTCOME_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"events":[{"id":"'"$(uuidgen)"'","type":"signup","occurred_at":"${new Date().toISOString().slice(0, 10)}T10:15:00+09:00"}]}'`;
  const trigger = `-- キーは Vault に置く。アプリのコードには書かない
-- ybm_live_... を、作ったキーに置き換える
select vault.create_secret('ybm_live_...', 'yabumi_outcome_key');

create or replace function private.notify_yabumi_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := '${endpoint}',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'yabumi_outcome_key')
    ),
    body := jsonb_build_object('events', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(),  -- 会員の ID は使わない
      'type', 'signup',
      'occurred_at', now()
    )))
  );
  return new;
end;
$$;

revoke all on function private.notify_yabumi_signup() from public, anon, authenticated, service_role;

-- public.profiles は、自分の会員の表の名前に変える
create trigger notify_yabumi_signup
  after insert on public.profiles
  for each row execute function private.notify_yabumi_signup();`;

  return (
    <div className="flex flex-col gap-4 max-sm:gap-3">
      <PageHeader title="成果を自動で記録する" />
      <div className="flex flex-col gap-1 text-sm leading-[1.8] text-muted">
        <p>会員登録や有料の会員になった数を、自分のサイトから自動で送れます。</p>
        <p>この設定がわからない方は、「分析」の「成果」で自分で記録してください。</p>
        <p>届いた数は、「分析」の「成果」に出ます。</p>
      </div>

      <Section title="送るときに使うキー">
        {active.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line">
            {active.map((k) => {
              const name = k.label || null;
              return (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm first:pt-0">
                  <div className="flex flex-col gap-0.5">
                    <p>
                      <span className="font-bold">{name ?? "名前のないキー"}</span>
                      <code className="ml-2 font-mono text-[13px] text-muted">{k.prefix}…</code>
                    </p>
                    <p className="num text-xs text-faint">
                      作った日 {ymd(k.created_at)}・{k.last_used_at ? `最後に使った日時 ${ymdhm(k.last_used_at)}` : "まだ使っていません"}
                    </p>
                  </div>
                  <RevokeKeyButton projectId={project.id} keyId={k.id} name={name} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">まだキーがありません。</p>
        )}
        <IssueKeyForm projectId={project.id} full={active.length >= OUTCOME_API_LIMITS.keysPerProject} />
      </Section>

      <Section title="送り方">
        <div className="flex flex-col gap-1 text-sm leading-[1.8]">
          <p>送れるのは、次の 2 種類です。</p>
          <ul className="list-disc pl-5">
            <li>
              <code className="font-mono">signup</code>: 申し込み・会員登録
            </li>
            <li>
              <code className="font-mono">subscribe</code>: 有料の会員になった
            </li>
          </ul>
          <p>メールアドレスや会員の ID は、送らないでください。</p>
          <p>送ると、そのとき送った分をすべて受け付けません。</p>
        </div>
        <DisclosureBox label="送り方の例を表示" bodyClassName="mt-2 flex flex-col gap-3 text-[14px] leading-[1.75]">
          <p className="font-bold">curl で 1 件送る</p>
          <Code>{curl}</Code>
          <p className="font-bold">Supabase のトリガーから送る</p>
          <p className="text-muted">会員の表に行が追加されたときに、1 件送ります。送れなくても、会員登録は止まりません。</p>
          <Code>{trigger}</Code>
          <p className="font-bold">送るときの決まり</p>
          <ul className="list-disc pl-5 text-muted">
            <li>id には、送るたびに新しいランダムな値を入れてください。</li>
            <li>同じ id を送り直しても、二重には数えません。</li>
            <li>occurred_at は、起きた日時です。8 日前までを受け付けます。</li>
            <li>utm_source と utm_campaign も送れます。短縮リンクから来た人の URL に付いている値です。</li>
            <li>1 回に {OUTCOME_API_LIMITS.batch} 件まで送れます。</li>
            <li>
              送れるのは、キーごとに 1 分 {OUTCOME_API_LIMITS.minuteCalls} 回・1 日 {OUTCOME_API_LIMITS.dayCalls.toLocaleString("ja-JP")} 回までです。
            </li>
            <li>サーバーから送ってください。ブラウザからは送れません。</li>
          </ul>
        </DisclosureBox>
      </Section>

      <Section title="届いた数">
        {u ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {(
              [
                ["今日", u.today],
                ["直近 7 日", u.week],
              ] as const
            ).map(([label, p]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="num">
                  受け付けた数 {p.accepted.toLocaleString("ja-JP")} 件・同じ id で数えなかった数 {p.duplicate.toLocaleString("ja-JP")} 件
                  {Object.entries(p.rejected).map(([r, n]) => (
                    <span key={r}>
                      ・{REJECT_LABEL[r] ?? r} {Number(n).toLocaleString("ja-JP")} 回
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted">まだ届いていません。</p>
        )}
      </Section>

      <div>
        <ButtonLink href={`/projects/${project.id}/metrics`} variant="secondary" size="sm">
          ← 分析
        </ButtonLink>
      </div>
    </div>
  );
}
