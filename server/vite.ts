import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer, createLogger } from "vite";
import { type Server } from "http";
import viteConfig from "../vite.config";
import { nanoid } from "nanoid";
import {
  createStaticFileMiddleware,
  registerFreshMetadataRoutes,
  setNoStoreHeaders,
} from "./staticDelivery";
import { registerMarketingSsrRoutes } from "./marketingSsr";
import { addDevelopmentStartupPresentation } from "./developmentStartupPresentation";

const viteLogger = createLogger();

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    fs: viteConfig.server?.fs,
    middlewareMode: true,
    hmr: false,  // Disable HMR to avoid WebSocket port conflicts
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        // Only exit on truly fatal Vite startup errors, not runtime warnings
        // (e.g. WebSocket disconnect messages must not kill the server)
        if (msg.includes("Failed to load config") || msg.includes("Cannot find module")) {
          process.exit(1);
        }
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  app.use(vite.middlewares);
  registerMarketingSsrRoutes(app, async () => {
    const clientTemplate = path.resolve(
      import.meta.dirname,
      "..",
      "client",
      "index.html",
    );
    let template = await fs.promises.readFile(clientTemplate, "utf-8");
    template = template.replace(
      `src="/src/main.tsx"`,
      `src="/src/main.tsx?v=${nanoid()}"`,
    );
    return (await vite.transformIndexHtml("/", addDevelopmentStartupPresentation(template)))
      .replace(/<script[^>]*src="\/@vite\/client"[^>]*><\/script>\s*/g, "");
  });
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );
      // Strip the @vite/client script tag — HMR is disabled (hmr: false) but
      // Vite still injects it, which causes a WebSocket error in the console.
      const page = (await vite.transformIndexHtml(url, addDevelopmentStartupPresentation(template)))
        .replace(/<script[^>]*src="\/@vite\/client"[^>]*><\/script>\s*/g, "");
      setNoStoreHeaders(res);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express, customDistPath?: string) {
  const distPath = customDistPath
    ? path.resolve(customDistPath)
    : path.resolve(import.meta.dirname, "..", "client", "dist");

  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  const serveSandboxIndex = (_req: express.Request, res: express.Response) => {
    setNoStoreHeaders(res);
    const indexPath = path.resolve(distPath, "index.html");
    const html = fs.readFileSync(indexPath, "utf-8");
    const banner = `<div id="mpm-billing-sandbox-banner" style="position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#b45309;color:#fff;font-family:system-ui,-apple-system,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.06em;text-align:center;padding:6px 12px;border-bottom:2px solid #f59e0b;box-shadow:0 2px 8px rgba(0,0,0,0.45);">BILLING SANDBOX — TEST MODE · Isolated Local DB · Stripe Test Keys Only</div><style>body{padding-top:30px !important;}</style>`;
    res.status(200).set({ "Content-Type": "text/html" }).end(html.replace("<body>", `<body>${banner}`));
  };

  registerFreshMetadataRoutes(app, distPath);
  if (process.env.BILLING_SANDBOX_MODE === "true") {
    app.get(["/", "/index.html"], serveSandboxIndex);
  }
  for (const middleware of createStaticFileMiddleware(distPath)) app.use(middleware);

  // Serve index.html with NO cache so users always get the latest version
  app.use("*", (_req, res) => {
    if (process.env.BILLING_SANDBOX_MODE === "true") {
      serveSandboxIndex(_req, res);
      return;
    }
    setNoStoreHeaders(res);
    const indexPath = path.resolve(distPath, "index.html");
    res.sendFile(indexPath);
  });
}
