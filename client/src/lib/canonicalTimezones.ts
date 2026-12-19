export function detectedTimezone(): string | null {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timezone) return null;
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    return null;
  }
}

export const SUPPORTED_TIMEZONES = [
  { timezone: "America/New_York", label: "Eastern Time" },
  { timezone: "America/Chicago", label: "Central Time" },
  { timezone: "America/Denver", label: "Mountain Time" },
  { timezone: "America/Los_Angeles", label: "Pacific Time" },
  { timezone: "America/Anchorage", label: "Alaska Time" },
  { timezone: "Pacific/Honolulu", label: "Hawaii-Aleutian Time" },
  { timezone: "America/Phoenix", label: "Arizona" },
  { timezone: "America/Toronto", label: "Toronto" },
  { timezone: "America/Vancouver", label: "Vancouver" },
  { timezone: "America/Edmonton", label: "Edmonton" },
  { timezone: "America/Winnipeg", label: "Winnipeg" },
  { timezone: "America/Halifax", label: "Halifax" },
  { timezone: "America/St_Johns", label: "Newfoundland" },
  { timezone: "America/Regina", label: "Saskatchewan" },
  { timezone: "Europe/London", label: "United Kingdom" },
  { timezone: "Australia/Sydney", label: "Sydney" },
  { timezone: "Australia/Melbourne", label: "Melbourne" },
  { timezone: "Australia/Brisbane", label: "Brisbane" },
  { timezone: "Australia/Adelaide", label: "Adelaide" },
  { timezone: "Australia/Darwin", label: "Darwin" },
  { timezone: "Australia/Perth", label: "Perth" },
  { timezone: "Australia/Hobart", label: "Hobart" },
  { timezone: "Pacific/Auckland", label: "New Zealand" },
  { timezone: "Pacific/Chatham", label: "Chatham Islands" },
  { timezone: "Asia/Kolkata", label: "India Standard Time" },
  { timezone: "UTC", label: "UTC" },
] as const;

const TIMEZONE_LABELS: Record<string, string> = {
  "America/New_York": "Eastern Time",
  "America/Detroit": "Eastern Time",
  "America/Indiana/Indianapolis": "Eastern Time",
  "America/Chicago": "Central Time",
  "America/Indiana/Knox": "Central Time",
  "America/Denver": "Mountain Time",
  "America/Phoenix": "Mountain Time",
  "America/Los_Angeles": "Pacific Time",
  "America/Anchorage": "Alaska Time",
  "Pacific/Honolulu": "Hawaii-Aleutian Time",
};

export function normalizeTimezoneIdentifier(timezone: string): string {
  try {
    const resolved = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
    }).resolvedOptions().timeZone;
    return resolved === "Asia/Calcutta" ? "Asia/Kolkata" : resolved;
  } catch {
    return timezone;
  }
}

export function timezoneLabel(timezone: string): string {
  const normalized = timezone === "Asia/Calcutta" ? "Asia/Kolkata" : timezone;
  return SUPPORTED_TIMEZONES.find((entry) => entry.timezone === normalized)?.label
    ?? TIMEZONE_LABELS[normalized]
    ?? normalized;
}