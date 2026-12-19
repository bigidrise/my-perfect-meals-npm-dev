import {
  SUPPORTED_TIMEZONES,
  timezoneLabel,
} from "@/lib/canonicalTimezones";

describe("canonical timezone choices", () => {
  it("uses stable US labels for the bounded choices", () => {
    expect(SUPPORTED_TIMEZONES.slice(0, 4)).toEqual([
      { timezone: "America/New_York", label: "Eastern Time" },
      { timezone: "America/Chicago", label: "Central Time" },
      { timezone: "America/Denver", label: "Mountain Time" },
      { timezone: "America/Los_Angeles", label: "Pacific Time" },
    ]);
  });

  it("does not localize or append changing DST names to labels", () => {
    expect(timezoneLabel("America/New_York")).toBe("Eastern Time");
    expect(timezoneLabel("Europe/London")).toBe("United Kingdom");
    expect(timezoneLabel("Asia/Kolkata")).toBe("India Standard Time");
    expect(timezoneLabel("Asia/Calcutta")).toBe("India Standard Time");
    expect(timezoneLabel("America/Phoenix")).toBe("Arizona");
  });
});

describe("international timezone selection", () => {
  test.each([
    "Asia/Kolkata",
    "America/Chicago",
    "America/Toronto",
    "Europe/London",
    "Australia/Sydney",
    "Pacific/Auckland",
    "UTC",
  ])("includes supported timezone %s", timezone => {
    expect(SUPPORTED_TIMEZONES.some(entry => entry.timezone === timezone)).toBe(true);
  });

  it("contains only unique runtime-supported timezone identifiers", () => {
    const identifiers = SUPPORTED_TIMEZONES.map(entry => entry.timezone);
    expect(new Set(identifiers).size).toBe(identifiers.length);
    for (const timeZone of identifiers) {
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone })).not.toThrow();
    }
  });
});
