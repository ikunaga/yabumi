-- 今日の用語の列の説明から、閉じた日の説明を外す（20261231100000_drop_learning_term_dismissed で閉じた日の列を消した。
-- 20261103150000_learning の -- コメントには「閉じた日」が残り、ER 図の補足に出ていた）
comment on column public.notification_prefs.learning_term_key is 'その日に出した「今日の用語」（同じ日は同じ語にする。日は learning_term_on。4.47）。サーバー（learning_today_term）だけが書く';
