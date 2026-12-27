-- 自動投稿の AI の枠を使い切った・残りわずかの知らせ（src/lib/auto-post/quota.ts。2026-12-27 本番の ddy で、枠を使い切ったことが利用者に知らされなかった）。
-- スマホの通知とメールを、プロジェクトごと・月ごと・枠の種類ごとに 1 回にするため、notification_log の kind に 2 つ足す（列・表・権限は変えない。前の定義は 20261129100000_auto_send_expired.sql）
alter table public.notification_log drop constraint notification_log_kind_check;
alter table public.notification_log add constraint notification_log_kind_check
  check (kind in ('behind', 'weekly', 'overdue', 'auto_held', 'auto_review', 'auto_remind', 'auto_stop', 'auto_hold', 'auto_release', 'auto_failed', 'auto_expired', 'auto_quota', 'auto_quota_low'));
