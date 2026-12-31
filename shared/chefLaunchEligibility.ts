import { z } from "zod";

export const CHEF_LAUNCH_MIN_AUDIENCE = 5000;

export const CHEF_LAUNCH_PLATFORMS = [
  "instagram",
  "facebook",
  "youtube",
  "tiktok",
] as const;

const platformHosts = {
  instagram: "instagram.com",
  facebook: "facebook.com",
  youtube: "youtube.com",
  tiktok: "tiktok.com",
};

export const chefLaunchAudienceSchema = z.object({
  platform: z.enum(CHEF_LAUNCH_PLATFORMS),
  profileUrl: z.string().trim().max(500).url(),
  audienceSize: z.number().int()
    .min(CHEF_LAUNCH_MIN_AUDIENCE)
    .max(1000000000),
  activeOriginalContent: z.literal(true),
}).strict().refine(value => {
  try {
    const url = new URL(value.profileUrl);
    const host = platformHosts[value.platform];

    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.hostname === host ||
       url.hostname === `www.${host}` ||
       url.hostname === `m.${host}`) &&
      url.pathname.length > 1;
  } catch {
    return false;
  }
}, {
  message: "Provide a public profile URL for the selected platform.",
  path: ["profileUrl"],
});
