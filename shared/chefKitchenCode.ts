const PREFIX = "MPM-CHEF-";
const SLUG = /^[a-z0-9_-]{2,80}$/;

export function makeChefKitchenCode(slug: string): string | null {
  if (!SLUG.test(slug)) return null;
  return PREFIX + slug.toUpperCase();
}

export function resolveChefKitchenCode(code: string): string | null {
  const normalized = code.trim().toUpperCase();

  if (!normalized.startsWith(PREFIX)) return null;

  const slug = normalized.slice(PREFIX.length).toLowerCase();

  return SLUG.test(slug) ? slug : null;
}

export function chefKitchenInvitationPath(slug: string): string {
  if (!SLUG.test(slug)) throw new Error("Invalid kitchen");
  return `/join/kitchen/${encodeURIComponent(slug)}`;
}
