// 本物の AI を呼ぶ比べ（evals/*.eval.ts）だけを流す設定。ふだんの `pnpm test` には入らない
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  test: { root: fileURLToPath(new URL("..", import.meta.url)), include: ["evals/**/*.eval.ts"], testTimeout: 3_600_000, maxWorkers: 1 },
});
