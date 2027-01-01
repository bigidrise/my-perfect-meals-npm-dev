const PRODUCTION_ORIGINS = new Set([
  "https://app.myperfectmeals.ai",
  "https://app.myperfectmeals.com",
]);

function httpsOrigin(value?: string): string | null {
  if (!value?.trim()) return null;

  try {
    const raw = value.trim();
    const url = new URL(
      raw.includes("://") ? raw : `https://${raw}`
    );

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) return null;

    return url.origin;
  } catch {
    return null;
  }
}

/** Resolve links from trusted server configuration, never request headers. */
export function resolveMealShareOrigin(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const deployed = ["1", "true"].includes(
    (env.REPLIT_DEPLOYMENT || "").toLowerCase()
  );

  const devOrigin = httpsOrigin(env.REPLIT_DEV_DOMAIN);

  if (!deployed && devOrigin) {
    const host = new URL(devOrigin).hostname;

    if (host.endsWith(".replit.dev")) {
      return devOrigin;
    }
  }

  if (!deployed && env.NODE_ENV !== "production") {
    return null;
  }

  const configured = httpsOrigin(env.NEXT_PUBLIC_APP_URL);

  return configured && PRODUCTION_ORIGINS.has(configured)
    ? configured
    : "https://app.myperfectmeals.ai";
}
