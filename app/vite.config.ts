import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const aqui = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: aqui("./web"),
  publicDir: aqui("./public"),
  plugins: [react()],
  resolve: {
    alias: { "@": aqui("./web/src"), "@comum": aqui("./compartilhado") },
  },
  // O manual mora fora da pasta do app e entra na tela de ajuda.
  server: { fs: { allow: [aqui("."), aqui("../docs/4-manual")] } },
  build: {
    outDir: aqui("./dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    license: { fileName: "licencas.md" },
    rollupOptions: {
      input: { principal: aqui("./web/index.html"), laboratorio: aqui("./web/laboratorio.html") },
    },
  },
});
