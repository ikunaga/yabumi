-- ダウンロードの流入元の内訳（2026-12-16 オーナーの依頼）。App Store Downloads の Detailed の古い回を、直近 60 日までさかのぼって読む。
-- 回の processingDate とデータの日は 1 日ずれ、はじめてのダウンロードが 0 の日は行が残らないので、store_daily の行からは読み終えた回がわからない。
-- さかのぼりで読み終えたいちばん古い回の processingDate を残し、次の取り込みはそれより前の回から読む（null はまだ始めていない）。
-- この表はサーバーだけが読む（利用者への grant は無い）。列を足すだけで、ポリシーと grant は変えない
alter table public.app_store_report_requests add column sources_backfilled_before date;
