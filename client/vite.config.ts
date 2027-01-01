
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { PRIVATE_DEVELOPMENT_FILE_PATTERNS } from "../config/development-artifact-privacy";
import { isDevelopmentProject } from "../server/bootstrap/developmentEnvironmentGate";

export default defineConfig({
  plugins: [react()],
  define: {
    // A boolean only: see src/lib/guidedJourney/rollout.ts.
    __DEVELOPMENT_PROJECT_BUILD__: JSON.stringify(isDevelopmentProject(process.env)),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@shared": path.resolve(__dirname, "../shared")
    }
  },
  build: {
    rollupOptions: {}
  },
  server: {
    fs: { deny: PRIVATE_DEVELOPMENT_FILE_PATTERNS },
    host: "0.0.0.0",
    port: 5000,
    hmr: false,
    strictPort: true,
    allowedHosts: true
  }
});
