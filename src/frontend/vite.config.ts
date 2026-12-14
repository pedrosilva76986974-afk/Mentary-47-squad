import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import type { IncomingMessage } from "node:http";
import { defineConfig, type ProxyOptions } from "vite";

const API = "http://localhost:3000";

/**
 * Quando o pedido vem da própria página do Vite (inclusive do celular em dev:celular),
 * apresenta-o à API como vindo de localhost. Pedidos de outros sites mantêm o Origin
 * original e continuam sendo recusados pela API.
 */
function sameSiteAsLocal(upstream: { setHeader(name: string, value: string): void }, request: IncomingMessage) {
  const origin = request.headers.origin;
  if (!origin || !request.headers.host) return;
  try {
    if (new URL(origin).host === request.headers.host) upstream.setHeader("origin", API.replace(":3000", ":5173"));
  } catch {
    // Origin inválido: deixa como veio, e a API recusa.
  }
}

function api(extra?: ProxyOptions["configure"]): ProxyOptions {
  return {
    target: API,
    changeOrigin: true,
    configure(proxy, options) {
      proxy.on("proxyReq", (upstream, request) => sameSiteAsLocal(upstream, request));
      extra?.(proxy, options);
    },
  };
}

export default defineConfig({
  plugins: [react()],
  publicDir: "public",
  server: {
    port: 5173,
    // Só este computador abre o site de desenvolvimento (npm run dev:celular libera a rede).
    host: "127.0.0.1",
    proxy: {
      "/docs": api(),
      "/openapi.json": api(),
      "/health": api(),
      "/schools": api(),
      "/bncc": api(),
      "/saeb": api(),
      "/recovery-plans": api(),
      "/assessments": api(),
      "/questions": api(),
      "/documents": api((proxy) => {
        proxy.on("proxyReq", (upstream, _request, response) => {
          // A browser abort must also close the API connection so OCR can stop.
          const cancel = () => {
            if (!response.writableEnded) upstream.destroy();
          };
          response.once("close", cancel);
          upstream.once("close", () => response.off("close", cancel));
        });
      }),
    },
  },
  build: {
    outDir: fileURLToPath(new URL("../backend/public/", import.meta.url)),
    emptyOutDir: true,
  },
});
