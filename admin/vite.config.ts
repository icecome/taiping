/** Vite 构建配置：管理端静态产物输出到 Worker 项目的 dist/admin 目录。 */

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    outDir: "../dist/admin",
    emptyOutDir: true,
  },
});
