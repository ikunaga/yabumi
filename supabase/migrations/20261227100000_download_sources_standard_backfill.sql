-- DL の流入元の内訳を、App Store Downloads の Standard から読み直す（2026-12-27。Detailed は 5 人未満の値を省くので、DL の少ないアプリでは何も残らなかった）。
-- Standard の古い回を直近 60 日までさかのぼって読み、読み終えたいちばん古い回の processingDate を残す（null はまだ始めていない）。
-- 前の Detailed のさかのぼりの記録（sources_backfilled_before）は、本番のデータを書き換えずに残すため、別の列にした。
-- この表はサーバーだけが読む（利用者への grant は無い）。列を足すだけで、ポリシーと grant は変えない
alter table public.app_store_report_requests add column standard_backfilled_before date;
