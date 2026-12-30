import { defineConfig } from "vite";
import path from "node:path";
import base from "./vite.config";

// Frontend-only test server. Never start or proxy to an application backend.
export default defineConfig({
  ...base,
  envDir: false,
  cacheDir: path.resolve(import.meta.dirname, "node_modules", ".vite-barcode-mock"),
  plugins: [
    ...(base.plugins ?? []),
    {
      name: "refuse-unmocked-api-requests",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = (req.url ?? "").split("?")[0];

          if (pathname === "/api" || pathname.startsWith("/api/")) {
            res.statusCode = 503;
            res.end("REFUSED: API requests must be mocked in barcode tests.");
            return;
          }

          next();
        });
      },
    },
  ],
  server: {
    ...base.server,
    host: "127.0.0.1",
    port: 5056,
    strictPort: true,
    allowedHosts: [],
    proxy: undefined,
  },
});
