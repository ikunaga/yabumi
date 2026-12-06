import "server-only";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseManual, type ManualPage } from "./manual";

// マニュアルのファイルを読む（src/content/manual/*.md）。関数に入るように next.config.ts の outputFileTracingIncludes で足している。
// 読んだものは、サーバーの 1 つの処理の間は覚えておく（ファイルはデプロイのたびにしか変わらない）
const DIR = join(process.cwd(), "src/content/manual");
let cached: Promise<ManualPage[]> | null = null;

export function loadManual(): Promise<ManualPage[]> {
  cached ??= (async () => {
    const names = (await readdir(DIR)).filter((n) => n.endsWith(".md")).sort();
    return Promise.all(names.map(async (n) => parseManual(n, await readFile(join(DIR, n), "utf8"))));
  })().catch((e) => {
    cached = null;
    throw e;
  });
  return cached;
}
