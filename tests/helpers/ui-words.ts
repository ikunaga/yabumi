// 画面で使わない言葉（docs/design/ui-words.md の表と同じ ID）。tests/ui-wording.test.ts が画面の文から探す。
// 表に行を足したら、ここにも同じ ID で足す（テストが 2 つの ID がそろっているかを確かめる）

export type UiWordRule = {
  id: string;
  // 見つける形。文 1 つ（画面の文のまとまり）に当てる
  pattern: RegExp;
};

export const UI_WORD_RULES: UiWordRule[] = [
  { id: "ana", pattern: /穴/ },
  // 助詞のあとの「直す」だけ。「つなぎ直す」「入れ直す」のような、やり直しの意味は使ってよい
  { id: "naosu", pattern: /(^|[をでがはもとへ、。「」\s（])直[すしせさ]/ },
  { id: "okyaku", pattern: /お客さん/ },
  // 「比べは 12/11 から」（何と比べるかを書く。2026-12-06 PM の依頼）
  { id: "kurabe", pattern: /比べは/ },
  // 離れた所から入力欄を指す見出し（2026-12-30 オーナーの指摘。ほかの「この欄」は、入力欄のすぐそばの文なのでよい）
  { id: "konoran", pattern: /この欄について/ },
  { id: "renkei", pattern: /連携|接続/ },
  { id: "zumi", pattern: /公開済み|投稿済み|送った投稿|^送った$/ },
  { id: "jidou", pattern: /自動の投稿/ },
  // 会話の返事を書く相手の名前は「ふみ」（2026-12-31 オーナーの決定）。札の「AI」・「AI の案」など、AI が作ったものを指す言い方は対象外
  { id: "fumi", pattern: /AI が答えます|AI が 1 つずつ質問|答えを考えています/ },
  // 最初の画面の名前は「ホーム」（2026-11-21 オーナーの決定）。画面の名前でない「概要」は引っかけない
  { id: "home", pattern: /概要(?:へ|に戻る|の「|の帯|の画面|で見られ|から開|に「)|^Overview$/ },
  // 手で投稿する・手で出す（2026-11-21 オーナーの指示。手動で投稿する）。「手で記録」「手で入力」は対象外
  { id: "shudou", pattern: /手で(?:は)?(?:投稿|出)|・手で(?![一-龯ぁ-んァ-ン])/ },
  // 作る側の「1 回分の投稿」の意味の「回」。回数（1 回・毎回・2 回まで・回数）は使ってよい
  {
    id: "kai",
    pattern:
      /(その|この|次の|最初の|前の|新しい|これからの|これまでの|ほかの|どの|ない|った|した|れた|いた|けた|せた)回(?![数目転])|回ごと|回分|回の記録|まだ回|[1１] 回分/,
  },
  { id: "mihon1", pattern: /見本の ?[1１] ?回/ },
  // 画像を「右に 90° 回す」・「言い回し」・「1 回しか」は使ってよい
  { id: "mawasu", pattern: /(?<!° ?|言い)回(す|し(?!か)|さ)/ },
  // ボタンの「やめる」（2026-12-04 オーナーの指示。ボタンは「キャンセル」）。文の中の「〜をやめる」は確認役が見る
  { id: "yameru", pattern: /^(やめる|やめています…)$/ },
  { id: "zairyo", pattern: /材料/ },
  { id: "bamen", pattern: /場面/ },
  { id: "machi", pattern: /確かめ待ち/ },
  { id: "tashikame", pattern: /確かめ([でがをのも]|は(?!じ)|$|[。）」])/ },
  // 「2 段階認証」は、ほかのサービスと同じ呼び名なので除く（2026-12-12 PM の了承）
  { id: "dankai", pattern: /段階(?!認証)|(?<![2２]\s?)段階認証|段取り/ },
  { id: "shurui", pattern: /^種類(（[^）]*）)?$/ },
  { id: "tsukaimichi", pattern: /使い道/ },
  { id: "hashira", pattern: /柱/ },
  { id: "katanobun", pattern: /型の文/ },
  { id: "umetarei", pattern: /埋めた例/ },
  { id: "haishinsaki", pattern: /配信先/ },
  { id: "azukaru", pattern: /預か/ },
  { id: "hikkakaru", pattern: /引っかか/ },
  { id: "ikisaki", pattern: /行き先/ },
  // データを消すときは「削除する」（「消してから」を見つける。ほかの「消す」は文の意味で決まるので、確認役が見る）
  { id: "sakujo", pattern: /消してから/ },
  { id: "kumitate", pattern: /組み立て/ },
  // 終わった意味の「済み」「済んだ」。「〜しなくて済む」・「送信済み」など（zumi）は除く
  { id: "sumi", pattern: /済みました|済んだ|済んで|済みにし|済みにする|^済み(\s|$)/ },
  { id: "sekkei", pattern: /設計/ },
  { id: "kisoku", pattern: /規則/ },
  { id: "ugoku", pattern: /動いて(いる|います)/ },
  // 「秘密鍵」（.p8 ファイル）は Apple の画面の呼び方なので使ってよい
  { id: "junbichu", pattern: /準備中/ },
  { id: "kagi", pattern: /(?<!秘密)鍵/ },
  // 「足りない」「足りる」は不足の意味なので除く（足り は当たらない）
  { id: "tasu", pattern: /足[しすさせそ]/ },
  { id: "sashikomu", pattern: /差し込/ },
  { id: "kata", pattern: /(投稿|説明)の型|型にして/ },
  { id: "tashikameru", pattern: /確かめ/ },
  { id: "midashi", pattern: /見出し/ },
  { id: "shirushi", pattern: /印を外/ },
  { id: "gazoai", pattern: /画像の ?AI/ },
  // 「時間帯」「携帯」「地帯」「包帯」「一帯」「世帯」は使ってよい
  { id: "obi", pattern: /(?<![間携地包一世])帯/ },
  // 使える量の意味の「枠」だけ。画像のスマホの枠・空き枠・席や時間の枠は使ってよい
  { id: "waku", pattern: /枠(が|を使い切|（)/ },
  { id: "matatsukae", pattern: /また使えます/ },
  { id: "zentai", pattern: /yabumi ?全体/ },
  { id: "kiroku", pattern: /記録できます/ },
  { id: "natsujikan", pattern: /夏時間/ },
  { id: "vercel", pattern: /Vercel/ },
  // 投稿の見られた数の呼び方（2026-12-31 PM の依頼で、画面全体を「見られた数」にそろえた）。ストアの「ページの閲覧数」は確認役が見る
  { id: "etsuran", pattern: /(?<!ページの)閲覧数|あたりの表示(?!名)|表示回数|アクセス数/ },
  // 下書きに決めてある日を「予定」と書く（予約と区別がつかない。2026-12-31 ja-copy-reviewer・PM）
  { id: "yotei", pattern: /^予定 ?(\d|\{|$)/ },
  // 名前・メールアドレスの 1 文字目を出した丸を「頭文字」と書く（2026-12-31 PM の依頼・ja-copy-reviewer）
  { id: "kashiramoji", pattern: /頭文字/ },
  // SNS の「トークン」（2026-12-31 ja-copy-reviewer・PM。「SNS につなぐための情報」と書く）
  { id: "token", pattern: /トークン/ },
  // 「数字の権限つきでつなぐ」（どの操作かわからない。「つなぐときに〜を許可する」と書く。2026-12-31 ja-copy-reviewer・PM）
  { id: "kengentsuki", pattern: /権限つきでつな/ },
  // 日時の名札の「編集 12/31」（ボタンの「編集」と同じ字になる。「編集した日」と書く。2026-12-31 ja-copy-reviewer・PM）
  { id: "henshubi", pattern: /(^|\s)編集 (\d|\{…\})/ },
  // 投稿の「ID」（何のことかわからない。「投稿を開くリンク」か「X で見る ↗」で書く。2026-12-31 ja-copy-reviewer・PM）
  { id: "postid", pattern: /投稿の ID/ },
  // SNS から数字を「読んだ」（「取り込んだ」にそろえる。2026-12-31 ja-copy-reviewer・PM）
  { id: "torikomu", pattern: /から読んだ/ },
  // 手順の区切りの「›」（› は一覧の行を開く印。「〜を押し、「〜」を選びます」と書く。ui-writing.md の決まり 9。2026-12-31 ja-copy-reviewer・PM）
  { id: "tejun", pattern: /\S ›\s?「/ },
  // 「Meta」で SNS をまとめない（Threads・Instagram・Facebook と名前を並べる。2026-12-31 ja-copy-reviewer・PM）
  { id: "meta", pattern: /Meta の/ },
  // X の料金の呼び方（「X に払う料金」にそろえる。2026-12-31 ja-copy-reviewer）
  { id: "xryokin", pattern: /X に払う費用|X に送る料金/ },
  // SNS の混雑・障害を「X につながりませんでした」と書かない（アカウントが外れたと読まれる。2026-12-31 ja-copy-reviewer）
  { id: "sokutsugou", pattern: /(X|Threads|Instagram|Facebook|YouTube|TikTok|GitHub|\{…\}) につながりませんでした/ },
  // 端末のメニューの名前を写す「ホーム画面に追加」（かぎかっこ）と「スマホのホーム画面」は使ってよい
  { id: "homegamen", pattern: /(?<!スマホの|「)ホーム画面/ },
  // 窓口・窓辺・窓際は使ってよい
  { id: "mado", pattern: /窓(?![口辺際])/ },
  { id: "banso", pattern: /伴走|声かけ|声をかけ|見守/ },
  { id: "address", pattern: /アドレス欄/ },
  // 投稿の数は「本」（2026-11-21 オーナーの決定）。「投稿 … 3 件」「12 回投稿」を見つける
  // ロードマップの項目は「タスク」（2026-11-22 オーナーの指示）。フォーマットの見本の変数 {次にやること} は投稿の本文なので除く
  { id: "yarukoto", pattern: /(?<!\{次に)やること/ },
  { id: "hon", pattern: /投稿[がは]? ?(\d|\{…\}) ?件|(\d|\{…\}) ?回投稿/ },
];

// 表にあるが、見つける形を決められない行（確認役が文の意味から見る）
export const UI_WORD_RULES_WITHOUT_PATTERN = ["server", "api", "githubapp", "unei", "project", "term", "okane", "hazusu", "moji", "tsunageru", "nini", "yakuwari", "komiai", "hinagata", "dnswords", "kuuran", "browser", "imayaru", "kasanaru", "xprofile", "urllink", "honbun", "uketori", "naoru", "nenmatagi", "tanni"];
