# 成果を受け取る API（案）

2026-12-06 オーナーの発案「yabumi 側に API を追加して、そこに投げてもらえるようにする」の設計の案。**コードはまだ書かない。** 9 の「決めてほしいこと」をオーナーが決めてから作る。

## 0. 目的と、だれが使えるか

- 分析の画面で、投稿のあとの流れを最後まで見られるようにする。流れは「クリック → ダウンロード → 会員登録 → 課金」。
  - クリックは、短縮リンクで数えている。
  - ダウンロードは、ストアから読んでいる。
  - 会員登録と課金（RevenueCat を使わない課金）は、利用者のサーバーの中で起きるので、yabumi には見えない。この API で、利用者のサーバーから送ってもらう。
- 想定する使い方（ddy など）: 自分のアプリやサイトに、自分のサーバー（Supabase など）がある人。会員登録の行ができたときに、DB のトリガーか Edge Function から yabumi に 1 件送る。
- アプリ以外の利用者:
  - **Web のサービス・ネットショップ:** 自分のサーバーがあれば、同じように使える。短縮リンクから来た人は URL に `utm_source`（SNS の名前）と `utm_campaign`（短縮リンクのコード）が付いている（src/lib/links/rules.ts の withTrackingParams）。これを申し込みのときに一緒に送ってもらえば、**どの SNS・どの投稿から来た人が申し込んだか**まで分かる。
  - **お店・教室・フリーランス:** 多くは自分のサーバーを持たない。予約や問い合わせは、予約サービス・フォームのサービスの中で起きる。そうしたサービスが「Webhook を送る」機能を持っていれば、そこから送れる可能性がある。ただし、どのサービスがどんな形で送れるかは調べていない。このため、**この人たちには、いまの「手で記録した成果」を正のままにする**。API は「自分でサーバーを触れる人向けの、任意の機能」と画面に書く。
  - アプリの中で起きた会員登録は、どの SNS から来た人かが分からない（ストアを通るので、URL の印が届かない）。合計の数だけになる。SNS ごとのダウンロード数は、ストアから読んでいる数字を使う。

## 1. 送る形

### 1.1 1 件ずつか、日ごとの合計か

**おすすめ: 1 件ずつのイベントで受け取り、yabumi の中では日ごとの合計だけを持つ。**

| 形 | 長所 | 短所 |
|---|---|---|
| A. 1 件ずつのイベント（おすすめ） | 送る側は、起きたときに 1 回呼ぶだけでよい（トリガーに 1 行足すだけ）。冪等キーで二重を防げる。SNS・短縮リンクごとに分けて数えられる | 呼び出しの回数が多くなる（8 の費用）。冪等キーを一時的に預かる必要がある |
| B. 日ごとの合計（「12/6 の会員登録は 14 件」を上書き） | 呼び出しは 1 日 1 回で済む。冪等キーが要らない（上書きなので） | 送る側で毎日集計するジョブを作る必要があり、ddy のような個人開発者でも手間が大きい。SNS ごとに分けると送る数が増える。時差のずれ（何時で日を区切るか）を送る側に任せることになる |

- A を基本にし、1 回の呼び出しで最大 50 件まで送れるようにする（まとめて送りたい人向け。呼び出しの回数を減らせる）。
- 中身はイベントの行として残さず、**受け取ったらすぐに日ごとの合計に足す**。イベントそのものは持たない（個人を特定できる手がかりを残さないため）。

### 1.2 送るもの（ペイロード）

```http
POST https://<yabumi の URL>/api/outcomes/v1/events
Authorization: Bearer ybm_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json

{
  "events": [
    {
      "id": "c0a8012e-5b1f-4c9e-9d2a-7f0e3c1b2a44",
      "type": "signup",
      "occurred_at": "2026-12-06T10:15:00+09:00",
      "count": 1,
      "utm_source": "x",
      "utm_campaign": "a1b2c3d4"
    }
  ]
}
```

| 項目 | 必須 | 決まり |
|---|---|---|
| `id` | ○ | 冪等キー。8〜64 字の英数字・`-`・`_`。**送る側で作ったランダムな値**（UUID など）にする。会員の ID やメールアドレスをそのまま使わない（3.3） |
| `type` | ○ | 1.3 の決まった種類か、登録した自由な名前 |
| `occurred_at` | ○ | 起きた日時。ISO 8601 の時差つき。範囲は 3.2 |
| `count` | － | 1〜1,000 の整数。省くと 1 |
| `utm_source` | － | 短縮リンクが付けた SNS の名前（`x`・`threads`・`instagram`・`facebook`・`tiktok`・`youtube`・`note`・`substack`・`link`）だけを受ける。ほかの値は「わからない」として数える |
| `utm_campaign` | － | 短縮リンクのコード（CODE_PATTERN と同じ形）。**そのプロジェクトの短縮リンクのコードと一致したときだけ**残し、それ以外は捨てる |

### 1.3 イベントの種類

- **決まった一覧:** いまの「手で記録した成果」と同じ名前にそろえ、2 つ足す。
  - `signup`（申し込み・会員登録）・`purchase`（買ってもらった）・`booking`（予約）・`inquiry`（問い合わせ）・`visit`（来店）。名前は OUTCOME_ACTIONS と同じ。依頼の `reservation` は、いまの名前の `booking` にそろえる。
  - 足す: `subscribe`（有料の会員になった・課金を始めた）、`activate`（使い始めた。たとえば最初の記録をつけた）。
- **自由な名前:** 画面で先に登録した名前だけ受ける（1 プロジェクト 5 個まで。`^[a-z][a-z0-9_]{1,31}$`）。表示名（日本語）は画面で付ける。
  - 登録していない名前は 400 で断る。何でも受けると、うっかり個人情報やゴミの名前が入り、分析の画面が崩れるため。

### 1.4 個人情報を受け取らないための決まり

- 受け取るのは **種類・日時・件数・どの SNS・どの短縮リンク** だけ。
- **知らない項目が 1 つでもあれば、その呼び出しをまるごと 400 で断る**（zod の strict。`user_id`・`email` などを付けて送ると、黙って捨てるのではなく断る。送る側が気づけるように）。
- 文字の項目は、上の形（英数字の決まった形）以外を断る。`@` を含む値は、どの項目でも断る。
- 冪等キーは、受け取ったらすぐ SHA-256 のハッシュにして保存し、元の値は持たない（3.3）。
- 本文・IP アドレス・User-Agent はログにも DB にも残さない（C8）。

## 2. 認証

- **プロジェクトごとの、書き込み専用のキー**（`ybm_live_` ＋ ランダムな 32 バイトを base64url にしたもの）。
  - yabumi の画面で発行する。発行した直後に **1 回だけ** 全文を出し、あとは先頭の 12 字（`ybm_live_ab1`）だけを出す。
  - DB には SHA-256 のハッシュだけを置く。キーは十分に長いランダムな値なので、遅いハッシュ（bcrypt など）は要らない。照合は、受け取ったキーのハッシュで行を引くだけにする（タイミングの差で中身が漏れない）。
  - 1 プロジェクトで、使えるキーは 2 つまで（入れ替えのときに、新旧を少しの間並べられるように）。
  - 画面の「取り消す」で、すぐに使えなくなる。最後に使った日時を出す（漏れに気づくため）。
- **このキーで読めるものは何もない。** 受け口は書き込みの 1 本だけで、返すのは「受けた件数・二重だった件数」だけ（ほかのプロジェクトの存在や、数の合計は返さない）。
- 受け口の形はジョブの合言葉（src/lib/jobs/auth.ts）と同じく `Authorization: Bearer`。キーの形が違う・見つからない・取り消し済みは、**どれも同じ 401 と同じ文**で返す（J3）。
- プロジェクトを削除する・退会すると、キーも消える（on delete cascade）。

## 3. 守り

### 3.1 回数の上限（関数の中で決め、呼び出し側からは変えられない。B3）

| 単位 | 上限（案） | こえたとき |
|---|---|---|
| キーごと・1 分 | 60 回の呼び出し | 429。`Retry-After` を付ける |
| キーごと・1 日 | 2,000 回の呼び出し、イベントは 10,000 件 | 429。その日はもう受けない |
| yabumi 全体・1 日 | イベント 100,000 件 | 503。運営者にメールで 1 日 1 回知らせる（K3） |

- 全体の上限は、**キーごとの上限の中で受けた分だけ**を数える（C6。1 人の連打で全員が止まらないように）。
- キーが間違っている呼び出しは、DB に何も書かずに断る。数はキーごとに数えられないので、Vercel の Firewall（IP ごとの上限）に任せる。Hobby で使えるかは確かめていない（9 の決めること）。IP で数える場合は、`X-Forwarded-For` の末尾だけを使う（C5）。

### 3.2 本文の大きさと日時の範囲

- 本文は 16 KB まで（50 件で足りる大きさ）。こえたら 413。`Content-Type: application/json` 以外は 415。
- `occurred_at` は、受け取った時刻から **5 分より先の未来は断る**（時計のずれだけ許す）。**8 日より前も断る**（送り直しは 1 週間で十分。昔の数字を後から書き換えられないように）。
- 日の区切りは日本時間（Asia/Tokyo）。`occurred_at` から yabumi が決める。受け取った時刻は yabumi が決める（D1）。

### 3.3 二重に数えない（冪等キー）

- `id` のハッシュを、プロジェクトごとに 35 日預かる。同じ `id` がもう一度来たら、**数えずに 200 で「二重」と返す**（送る側が送り直しても安全）。
- 「預かる」と「日ごとの合計に足す」は、1 つの DB の関数の中で、1 つのトランザクションで行う（J4。片方だけ残らないように）。
- 35 日をこえたハッシュは、毎日のジョブで消す。`occurred_at` を 8 日までに絞っているので、35 日あれば二重は起きない。
- 送る側に、`id` は **会員の ID から作らない**（ランダムな UUID にする）と書く。会員の ID から作ると、ハッシュでも「同じ人が何度も」が分かる手がかりになるため。

### 3.4 CORS（ブラウザから受けるか）

**おすすめ: サーバーからだけ受ける。CORS のヘッダーは返さない。**

- ブラウザから送るには、キーをページの JavaScript に書くことになり、**だれでもキーを見て、偽の成果をいくらでも送れる**。読めるものは無いので情報は漏れないが、数字が信用できなくなる。
- 応答に `Access-Control-Allow-Origin` を付けなければ、ブラウザは `Authorization` ヘッダー付きの呼び出しを送らない（事前の確認で止まる）。
- あとからブラウザ向けを足すなら、別の種類のキー（「公開してよいキー」）にする。その場合も、送ってよい元のサイト（Origin）を登録させる。上限は低くし、画面で「数字は目安」と出す。Origin はサーバーからなら偽れるので、守りにはならないことも書く。

### 3.5 そのほか（security-check の項目）

- **J1 フェイルオープンなし:** キーの照合・上限の確認に失敗したら、通さずに 503 を返す。
- **J2 エラーの中身:** 400 の理由は、項目の名前と決まり（「`type` が登録されていません」など）だけ。SQL やスタックは出さない。500 は定型文。
- **K1 記録:** キーごと・日ごとに、受けた数・断った数（理由ごと）を数える。画面の「最後に使った日時」と一緒に、利用者が見られるようにする。
- **I4 設定:** 受け口は `/api/outcomes/v1/` の下だけ。GET などほかの方法は 405。

## 4. 送る側の例

### 4.1 Supabase の DB のトリガーから送る（ddy を想定）

キーは、ddy の Supabase の **Vault** に置く。アプリやサイトのコードには書かない。

```sql
-- ddy の側。Vault に yabumi のキーを入れておく
select vault.create_secret('ybm_live_...', 'yabumi_outcome_key');

create or replace function private.notify_yabumi_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://<yabumi の URL>/api/outcomes/v1/events',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'yabumi_outcome_key')
    ),
    body := jsonb_build_object('events', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(),          -- 会員の ID は使わない
      'type', 'signup',
      'occurred_at', now()
    )))
  );
  return new;
end;
$$;

revoke all on function private.notify_yabumi_signup() from public, anon, authenticated, service_role;

create trigger notify_yabumi_signup
  after insert on public.profiles
  for each row execute function private.notify_yabumi_signup();
```

- pg_net は送り直しをしない。送れなかった 1 件は数えられないが、会員登録そのものは止めない（トリガーの中で失敗しても、登録は成功する）。
- 確実に数えたいときは、4.2 の Edge Function にし、失敗したら同じ `id` で送り直す。

### 4.2 Edge Function から送る（送り直しつき）

```ts
// ddy の側。キーは Edge Function の秘密の環境変数に置く
const res = await fetch("https://<yabumi の URL>/api/outcomes/v1/events", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("YABUMI_OUTCOME_KEY")}` },
  body: JSON.stringify({ events: [{ id: eventId, type: "subscribe", occurred_at: new Date().toISOString() }] }),
});
// 429・503・ネットワークの失敗のときは、少し待って同じ eventId で送り直す（二重には数えられない）
```

### 4.3 curl

```sh
curl -X POST "https://<yabumi の URL>/api/outcomes/v1/events" \
  -H "Authorization: Bearer $YABUMI_OUTCOME_KEY" \
  -H "Content-Type: application/json" \
  -d '{"events":[{"id":"'"$(uuidgen)"'","type":"inquiry","occurred_at":"2026-12-06T10:15:00+09:00","utm_source":"instagram"}]}'
```

### 4.4 応答

```json
{ "accepted": 1, "duplicate": 0 }
```

- 400: `{ "error": "invalid_event", "index": 0, "field": "type", "message": "登録していない種類です" }`
- 401: `{ "error": "unauthorized" }`（キーの形が違う・無い・取り消し済みは、どれも同じ）
- 429: `{ "error": "rate_limited" }` と `Retry-After`

## 5. 画面

### 5.1 キーを発行する場所

**おすすめ: Analytics の「成果」のカードから開く、新しい画面「成果を自動で記録する」。** プロジェクトの設定からも、同じ画面へのボタンを置く。

| 置き場所 | 長所 | 短所 |
|---|---|---|
| 分析の「成果」のカードから開く新しい画面（おすすめ） | 数字を見る場所の近くにある。アプリ以外の種類でも出せる | 画面が 1 つ増える |
| 「ストアと課金をつなぐ」の隣 | つなぐものが 1 か所に集まる | ストアの画面はアプリのときだけ出す（決定 D34）。お店・Web のサービスの人が見つけられない |
| プロジェクトの設定 | 設定は 1 か所 | 数字との関係が見えにくい。設定の画面がさらに長くなる |

画面の中身（案）:
- 上に 1 行。「自分のサイトやアプリのサーバーから、会員登録などの数を送ってもらえます。サーバーを触らない方は、使わなくて大丈夫です。」
- キーの一覧（名前・先頭の 12 字・作った日・最後に使った日・「取り消す」）と「キーを作る」。作った直後だけ全文と「コピー」を出す。
- 自由な名前の登録（名前と表示名。5 個まで）。
- 「送り方の例を表示」（開く欄に、4 の curl と Supabase の例）。
- 今日と直近 7 日の、受けた数・断った数（理由ごと）。

### 5.2 分析の画面での出し方

**おすすめ: 「成果」の 1 つのカードにまとめ、種類ごとに「自動」か「手で記録」のどちらか一方だけを数える。**

- 種類ごとに、API から 1 件でも届いたことがあれば、その種類は自動で記録しているとみなす。
- 手で入れる欄には「自動で記録しています」と出し、入れられないようにする。
- 両方を足すと、同じ申し込みを二重に数えやすいため。
- カードの見出しは、いまの「手で記録した成果」から「成果」に変える。種類ごとに、小さく「自動」「手で記録」の印を付ける。
- 流れの表示: 分析に「投稿のあとの流れ」を足す（クリック → ダウンロード → 会員登録 → 課金）。届いている数字だけを並べる。
- SNS ごと: `utm_source` 付きで届いた分は、SNS ごとの表に「会員登録」などの列を足す。届いていない分は「わからない」の行にまとめる。

| まとめ方 | 長所 | 短所 |
|---|---|---|
| 1 つのカードで、種類ごとにどちらか一方（おすすめ） | 二重に数えない。画面が増えない | 同じ種類を「自動」と「手」の両方で記録したい人には使えない |
| カードを分ける（「自動で記録した成果」と「手で記録した成果」） | 作りが簡単。混ざらない | 合計が見えない。同じ種類が 2 か所に出て、素人には違いが分かりにくい |
| 足して 1 つの数字にする | 数字が 1 つで見やすい | 二重に数えやすい。どちらから来た数かが分からない |

## 6. 表の案（RLS・grant）

マイグレーションのファイル名の時刻は、作るときの main の最新より後にする。

```sql
-- ① キー（ハッシュだけ）
create table public.outcome_api_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  key_hash bytea not null unique,               -- SHA-256。利用者にも見せない
  prefix text not null check (prefix ~ '^ybm_live_[A-Za-z0-9_-]{3}$'),
  label text not null default '' check (char_length(label) <= 40),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
alter table public.outcome_api_keys enable row level security;
create policy "outcome_api_keys_select_own" on public.outcome_api_keys
  for select to authenticated using ((select auth.uid()) = owner_id);
-- A1: key_hash を読ませない。列で絞る
grant select (id, project_id, prefix, label, created_at, last_used_at, revoked_at) on public.outcome_api_keys to authenticated;
-- 作る・取り消すは、サーバーの関数（下の issue / revoke）だけ。insert・update・delete の grant は付けない（A2・A3）

-- ② 自由な名前（利用者が登録する）
create table public.outcome_event_types (
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (name ~ '^[a-z][a-z0-9_]{1,31}$'
    and name not in ('signup', 'purchase', 'booking', 'inquiry', 'visit', 'subscribe', 'activate')),
  label text not null check (char_length(label) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (project_id, name)
);
alter table public.outcome_event_types enable row level security;
create policy "outcome_event_types_select_own" on public.outcome_event_types
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "outcome_event_types_insert_own" on public.outcome_event_types
  for insert to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  );
create policy "outcome_event_types_delete_own" on public.outcome_event_types
  for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.outcome_event_types to authenticated;
grant insert (project_id, name, label) on public.outcome_event_types to authenticated;  -- A3: 作成日時はサーバーが決める
-- 5 個までは、insert の前のトリガーで数えて断る

-- ③ 日ごとの合計（中身はこれだけ）
create table public.outcome_events_daily (
  project_id uuid not null references public.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  event_type text not null,
  source text not null default 'unknown',        -- SNS の名前か 'unknown'
  campaign text not null default '',             -- そのプロジェクトの短縮リンクのコードか ''
  count integer not null default 0 check (count between 0 and 10000000),
  updated_at timestamptz not null default now(),
  primary key (project_id, day, event_type, source, campaign)
);
create index outcome_events_daily_owner_idx on public.outcome_events_daily (owner_id, day);
alter table public.outcome_events_daily enable row level security;
create policy "outcome_events_daily_select_own" on public.outcome_events_daily
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "outcome_events_daily_delete_own" on public.outcome_events_daily
  for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.outcome_events_daily to authenticated;   -- 書き込みは下の関数だけ

-- ④ 冪等キーのハッシュ（35 日）と、⑤ キーごとの回数。どちらも利用者にも見せない（grant なし）
create table public.outcome_event_receipts (
  project_id uuid not null references public.projects (id) on delete cascade,
  id_hash bytea not null,
  received_at timestamptz not null default now(),
  primary key (project_id, id_hash)
);
create table public.outcome_api_usage (
  key_id uuid not null references public.outcome_api_keys (id) on delete cascade,
  bucket timestamptz not null,                  -- 1 分ごとの区切り。1 日の数は、その日の分を足す
  calls integer not null default 0,
  accepted integer not null default 0,
  rejected jsonb not null default '{}',         -- 理由ごとの数
  primary key (key_id, bucket)
);
alter table public.outcome_event_receipts enable row level security;
alter table public.outcome_api_usage enable row level security;
-- ポリシーも grant も付けない（サーバーの関数だけが触る）。画面に出す「受けた数・断った数」は、本人のキーの分だけを返す関数で出す
```

関数（どれも `security definer`・`set search_path = ''`。B1・B4）:

| 関数 | 呼ぶもの | すること |
|---|---|---|
| `record_outcome_events(p_key_hash bytea, p_events jsonb)` | service_role だけ（受け口の Route Handler から） | キーを引く → 取り消し済みなら拒否 → 上限（関数の中の定数）→ 各イベントを確かめる → 冪等キーを預かる（`on conflict do nothing`）→ 預かれた分だけ合計に足す → 回数を足す → `last_used_at` を更新。全部 1 つのトランザクション |
| `issue_outcome_api_key(p_project_id uuid, p_key_hash bytea, p_prefix text, p_label text)` | service_role だけ（サーバーの操作から。本人のプロジェクトかはサーバーで確かめ、関数でも owner を確かめる） | 使えるキーが 2 つあれば断る |
| `revoke_outcome_api_key(p_key_id uuid)` | authenticated（本人のキーだけ。`auth.uid()` で確かめる） | `revoked_at = now()` |
| `outcome_api_usage_summary(p_project_id uuid)` | authenticated（本人のプロジェクトだけ） | 直近 7 日の受けた数・断った数 |
| `prune_outcome_receipts()` | pg_cron の毎日のジョブ | 35 日をこえた冪等キーと、90 日をこえた回数を消す |

- それぞれ `revoke all on function ... from public, anon, authenticated, service_role;` のあと、上の表のロールにだけ `grant execute` する（docs/architecture.md 4.17）。
- キーは Route Handler（Node）で `crypto.randomBytes(32)` で作り、ハッシュを関数に渡す。全文は応答で 1 回だけ返し、どこにも保存しない。
- 結合テスト（tests/）:
  - 他人のキー・合計・自由な名前が読めないこと（anon と、別の利用者）。
  - authenticated が合計に insert や update をできないこと。
  - key_hash の列が読めないこと。
  - 取り消したキーで受け付けないこと。
  - 同じ `id` を 2 回送っても 1 回しか数えないこと。
  - 知らない項目（`email` など）を付けると 400 で、何も数えないこと。
  - 未来の日時・8 日より前の日時を断ること。
  - 上限をこえると 429 で、全体の数に入らないこと。
- H（他人に見せる機能）: 他人に見せる画面は無い。合計は本人だけが読む。
- A8（連鎖削除）: 本人の行にだけぶら下がる。

## 7. 規約（② に当たる）

新しく預かる情報・新しい使い道なので、**②（前もって知らせ、オーナーの了承を得る変更）** に当たる。docs/legal.md の「②の段取り」に沿って、機能を本番に出す前に知らせる。

### プライバシーポリシー「預かる情報」に足す行（案）

> 利用者が、自分のサービスのサーバーから本サービスの API で送る成果の数（種類・日・件数、短縮リンクから来た人のときは、どの SNS とどの短縮リンクか）。本サービスは、利用者の顧客の氏名・メールアドレス・会員の ID などは受け取りません（そうした項目を付けた送信は受け付けない作りにしています）。二重に数えないために送る側が付ける識別子は、ハッシュにして 35 日だけ預かります。API のキーはハッシュだけを保存します。

- 使い道: 分析の画面で、投稿のあとの成果を見せるため。
- 送り先: 新しい送り先は無い（Supabase と Vercel。どちらもいまの一覧にある）。
- 保存期間: 日ごとの合計とキーは、プロジェクトの削除・退会まで。冪等キーのハッシュは 35 日。キーごとの回数は 90 日。
- 消し方: 画面で、種類ごとに合計を削除できる。キーは「取り消す」。

### 利用規約に足す行（案）

> API のキーは、利用者が自分の責任で管理してください。キーが漏れたおそれがあるときは、すぐに画面で取り消してください。API で個人を特定できる情報を送らないでください。

## 8. 費用と、Vercel の関数の呼び出し回数

- **新しい有料の API は無い。** 月 3,000 円の予算は、いまの枠のまま。
- **Vercel の関数の呼び出し:**
  - いまは予約ジョブだけで月に約 4.3 万回（docs/architecture.md の「Vercel Hobby の制約」）。無料枠は月 100 万回。
  - 見込み: 100 人が 1 日 50 件ずつ 1 件ずつ送ると、1 日 5,000 回・月 15 万回。まとめて送る人が多ければ減る。
  - 最悪の場合: 全体の上限（1 日 10 万件）まで使われると、月 300 万件。1 回に 50 件まとめて送れば月 6 万回だが、1 件ずつなら月 300 万回で枠をこえる。**全体の上限は、呼び出しの回数でもかける**（たとえば全体で 1 日 2 万回）。
  - Active CPU: 1 回 20 ミリ秒として、月 15 万回で約 50 分（無料枠は月 4 時間。予約ジョブの約 1.2 時間と合わせて収まる）。
  - キーが間違っている呼び出しも、関数の呼び出しに数えられる。これを Vercel の Firewall で IP ごとに止められるかは、確かめが要る。
- **別の案:** 受け口を Supabase の Edge Function に置けば、Vercel の枠を使わない（Supabase の無料枠は月 50 万回）。ただし、関数の置き場所が 2 か所になり、デプロイと監視の手間が増える。
- **Supabase の DB:** 日ごとの合計は 1 プロジェクト 1 日に数行。100 人で年に約 40 万行・約 60 MB。冪等キーは 35 日分で、1 日 5,000 件なら約 17 万行・約 20 MB。無料枠（500 MB）の中だが、ほかの表と合わせて Usage で見る。
- 商用で提供するときは、Vercel を Pro にする前提（architecture.md のとおり）。Pro にしても、呼び出しの数の見方は同じ。

## 9. 決めてほしいこと（オーナー向け）

1. **作るかどうか、いつ作るか**
   - A. いま作る。ddy で最初に使う。
   - B. ddy で試したい分だけ（signup と subscribe のみ・画面は最小）を先に作る。
   - C. 待つ。手で記録する成果で足りるかを先に見る。
   - おすすめは B。使う人がまだ少なく、作りを小さくして試せるため。
2. **送る形**（1.1）: 1 件ずつ（おすすめ）か、日ごとの合計か、両方か。
3. **自由な名前**（1.3）: 先に登録した名前だけ受ける（おすすめ）か、何でも受けるか、自由な名前は無しにするか。
4. **ブラウザから受けるか**（3.4）: サーバーからだけ（おすすめ）か、「公開してよいキー」も作るか。
   - 公開してよいキーの長所: サーバーが無い人でも、サイトにタグを貼れば使える。
   - 短所: だれでも偽の数を送れるので、数字が信用できなくなる。
5. **キーを発行する場所**（5.1）: 分析から開く新しい画面（おすすめ）か、ストアの隣か、プロジェクトの設定か。
6. **手で記録した成果との関係**（5.2）: 種類ごとにどちらか一方（おすすめ）か、カードを分けるか、足すか。
7. **上限の値**（3.1）: キーごとに 1 分 60 回・1 日 2,000 回・イベントは 10,000 件、全体で 1 日 10 万件と 2 万回、の案でよいか。
8. **受け口の置き場所**（8）: Vercel（おすすめ。いまと同じ所）か、Supabase の Edge Function か。
9. **規約**（7）: ② として知らせる。施行日と、知らせを出す日を決める。
10. **日時の範囲**（3.2）: 8 日より前は断る、でよいか。送り直しをもっと長く許すなら、冪等キーを預かる日数も延ばす。

## 10. 参考にしたコード

- src/lib/links/rules.ts（withTrackingParams）: 短縮リンクは、行き先の URL に `utm_source`（SNS の名前）・`utm_medium=social`・`utm_campaign`（短縮リンクのコード）を付ける。App Store は `ct`、Google Play は `referrer` の中に付ける。
- supabase/migrations/20261011270000_short_links.sql: クリックは、行（link_clicks）と日ごとの合計（link_click_daily）に分けて持つ。書き込みは security definer の record_link_click だけ。
- supabase/migrations/20261102100000_general_product.sql: 手で記録した成果（project_outcomes_daily）。主キーは (project_id, day, action)、action は 5 種類。本人の insert・update・delete のポリシーがある。
- src/lib/jobs/auth.ts: `Authorization: Bearer` の完全一致を timingSafeEqual で比べ、合言葉が 32 字未満・未設定なら断る（フェイルオープンにしない）。
- store_credentials・credential-cipher: ストアのキーは、yabumi が相手のサービスを読むために**元の値が要る**ので、暗号化して持つ。この API のキーは照合だけなので、元の値は要らない。だから暗号化ではなく、ハッシュだけを持つ。
