// 使い方のマニュアル（src/content/manual/*.md）を読む。ファイルの頭に、題と関係する画面のパスを書く（2026-12-06 PM の決定）:
//   ---
//   title: 投稿をつくる
//   path: /projects/[id]/compose
//   ---
// パスが複数あるときは paths: [/projects/[id]/auto, /projects/[id]/auto/new] か、paths: のあとに「- パス」を 1 行ずつ。
// paths: [] のように空でもよい（ボタンは出さない）。
// [id] は、答えに画面へのボタンを付けるときに、いまのプロジェクトの id で埋める。ほかの [postId] などのあるパスは、どの画面の話かを AI に伝えるだけで、ボタンにはしない

export type ManualPage = { file: string; title: string; paths: string[]; body: string };

// パスとして受けるもの: / で始まり、英数字・-・_・/・[名前] だけ（? や # や外のサイトは受けない）
const PATH_RE = /^\/(?:[A-Za-z0-9_-]+|\[[A-Za-z]+\])(?:\/(?:[A-Za-z0-9_-]+|\[[A-Za-z]+\]))*$|^\/$/;
export const isManualPath = (p: string) => PATH_RE.test(p);
// ボタンにできるパス（[id] のほかに埋められない [名前] がない）
export const isLinkablePath = (p: string) => isManualPath(p) && !/\[(?!id\])[A-Za-z]+\]/.test(p);

const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2").trim();

export function parseManual(file: string, text: string): ManualPage {
  const src = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  const head = m ? m[1] : "";
  const body = (m ? src.slice(m[0].length) : src).trim();
  let title = "";
  const paths: string[] = [];
  let inList = false;
  for (const line of head.split("\n")) {
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (inList && item) {
      paths.push(unquote(item[1]));
      continue;
    }
    inList = false;
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, value] = kv;
    if (key === "title") title = unquote(value);
    else if (key === "path" && value.trim()) paths.push(unquote(value));
    else if (key === "paths") {
      const v = value.trim();
      if (v.startsWith("[")) paths.push(...v.replace(/^\[|\]$/g, "").split(",").map(unquote).filter(Boolean));
      else if (!v) inList = true;
      else paths.push(unquote(v));
    }
  }
  return { file, title: title || file.replace(/\.md$/, ""), paths: [...new Set(paths.filter(isManualPath))], body };
}

// マニュアルの全文を、AI に渡す 1 つの文にする（ファイル名の順。毎回同じ並びにして、プロンプトキャッシュを効かせる）
export function manualText(pages: ManualPage[]): string {
  return [...pages]
    .sort((a, b) => a.file.localeCompare(b.file))
    .map((p) => `<manual title="${p.title.replace(/"/g, "”")}" paths="${p.paths.join(" ")}">\n${p.body.replace(/<\/?manual\b/gi, "＜manual")}\n</manual>`)
    .join("\n\n");
}
