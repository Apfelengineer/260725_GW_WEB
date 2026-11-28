/** Tamanegiサーバーへ置く静的カレンダーを生成します。原本は既存の共通配置を維持。 */
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: "origin/Calendar",
  base: "./",
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: "../../../02_release/tamanegi/Calendar",
    emptyOutDir: true,
    rollupOptions: { input: { main: resolve(projectRoot, "origin/Calendar/index.html") } },
  },
});
