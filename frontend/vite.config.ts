/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { ROTAS_DA_API } from "./src/shared/config/rotasDaApi";

export default defineConfig(({ mode }) => {
  // Endereço da API para o proxy (ADR 0001). Lido do ambiente ou do frontend/.env.
  const apiTarget =
    loadEnv(mode, process.cwd(), "").API_PROXY_TARGET || "http://localhost:8000";
  // Só os caminhos da API vão para ela; o resto é tela do app (src/shared/config/rotasDaApi.ts).
  const proxy = { [ROTAS_DA_API]: apiTarget };

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      // Exposto na rede local para testar o layout mobile-first no celular.
      host: true,
      port: 5173,
      strictPort: true,
      // Front-end e API na mesma origem (ADR 0001): o cookie de renovação é SameSite=Strict.
      proxy,
    },
    preview: {
      host: true,
      port: 4173,
      proxy,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      // As telas renderizam o app inteiro; em paralelo, um teste longo passa dos 5 s padrão.
      testTimeout: 15000,
      restoreMocks: true,
    },
  };
});
