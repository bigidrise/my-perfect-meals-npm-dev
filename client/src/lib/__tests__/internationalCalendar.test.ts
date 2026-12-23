import {
  formatISOInTZ,
  addDaysISOSafe,
  getWeekStartFromDate,
  weekDatesInTZ,
  nextWeekISO,
  prevWeekISO,
  formatDateDisplay,
} from "@/utils/midnight";
import {
  normalizeTimezoneIdentifier,
} from "@/lib/canonicalTimezones";

describe("international calendar integrity", () => {
  test.each([
    "America/Chicago",
    "America/Toronto",
    "Europe/London",
    "Asia/Kolkata",
    "Australia/Sydney",
    "Pacific/Auckland",
    "Pacific/Chatham",
    "Pacific/Kiritimati",
    "Pacific/Honolulu",
  ])("preserves calendar dates in %s", timezone => {
    expect(addDaysISOSafe("2026-12-31", 1, timezone))
      .toBe("2027-01-01");

    expect(getWeekStartFromDate("2026-12-20", timezone))
      .toBe("2026-12-14");

    expect(weekDatesInTZ("2026-12-14", timezone)).toEqual([
      "2026-12-14", "2026-12-15", "2026-12-16",
      "2026-12-17", "2026-12-18", "2026-12-19",
      "2026-12-20",
    ]);

    expect(nextWeekISO("2026-12-14", timezone))
      .toBe("2026-12-21");

    expect(prevWeekISO("2026-12-14", timezone))
      .toBe("2026-12-07");

    expect(formatDateDisplay(
      "2026-12-14", { weekday: "long" }, timezone, "en"
    )).toBe("Monday");

    expect(formatDateDisplay(
      "2026-12-14", { weekday: "long" }, timezone, "es"
    )).toBe("lunes");
  });

  test.each([
    ["America/Chicago", "2026-12-18"],
    ["Asia/Kolkata", "2026-12-19"],
    ["Pacific/Auckland", "2026-12-19"],
    ["Europe/London", "2026-12-18"],
  ])("resolves the actual local date in %s", (timezone, expected) => {
    expect(formatISOInTZ(
      new Date("2026-12-18T20:00:00Z"), timezone
    )).toBe(expected);
  });

  it("handles Chicago daylight-saving boundaries", () => {
    expect(addDaysISOSafe("2026-03-07", 1, "America/Chicago"))
      .toBe("2026-03-08");
    expect(addDaysISOSafe("2026-03-08", 1, "America/Chicago"))
      .toBe("2026-03-09");
    expect(addDaysISOSafe("2026-11-01", 1, "America/Chicago"))
      .toBe("2026-11-02");
  });

  it("preserves leap-year calendar arithmetic", () => {
    expect(addDaysISOSafe("2028-02-28", 1, "Asia/Kolkata"))
      .toBe("2028-02-29");
    expect(addDaysISOSafe("2028-02-29", 1, "Pacific/Auckland"))
      .toBe("2028-03-01");
  });

  it("recognizes equivalent Indian timezone identifiers", () => {
    expect(normalizeTimezoneIdentifier("Asia/Calcutta"))
      .toBe(normalizeTimezoneIdentifier("Asia/Kolkata"));
  });

  it("recognizes equivalent US timezone identifiers", () => {
    expect(normalizeTimezoneIdentifier("US/Central"))
      .toBe(normalizeTimezoneIdentifier("America/Chicago"));
  });

  it("does not confuse distinct regional timezones", () => {
    expect(normalizeTimezoneIdentifier("Asia/Kolkata"))
      .not.toBe(normalizeTimezoneIdentifier("America/Chicago"));
  });
});
