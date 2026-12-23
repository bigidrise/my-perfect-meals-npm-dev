import {
  resolveEmergencyNumber,
  emergencyContactLabel,
  crisisSupportLabel,
} from "../../shared/regionalEmergency";

describe("Regional emergency directory", () => {
  test.each([
    ["US", "911"],
    ["CA", "911"],
    ["UK", "999"],
    ["GB", "999"],
    ["AU", "000"],
    ["NZ", "111"],
    ["IN", "112"],
    [" in ", "112"],
  ])("resolves %s correctly", (country, number) => {
    expect(resolveEmergencyNumber(country)).toBe(number);
  });

  test.each([undefined, null, "", "FR", "unknown", "en", "es", "Asia/Kolkata", "constructor"])(
    "never assumes physical location: %s", country => {
      expect(resolveEmergencyNumber(country)).toBeUndefined();
      expect(crisisSupportLabel(country)).toBeUndefined();
    }
  );

  test.each([
    ["US", "988"],
    ["CA", "988"],
    ["UK", "116 123"],
    ["GB", "116 123"],
    ["AU", "13 11 14"],
    ["NZ", "1737"],
    ["IN", "14416"],
  ])("resolves crisis support for %s", (country, number) => {
    expect(crisisSupportLabel(country, "en")).toContain(number);
    expect(crisisSupportLabel(country, "es")).toContain(number);
  });

  test("English and Spanish emergency guidance", () => {
    expect(emergencyContactLabel("IN", "en"))
      .toBe("your local emergency number (112)");
    expect(emergencyContactLabel("IN", "es"))
      .toBe("el número local de emergencias (112)");
  });

  test("unknown location retains actionable generic guidance", () => {
    expect(emergencyContactLabel(undefined, "en"))
      .toBe("your local emergency number");
    expect(emergencyContactLabel(undefined, "es"))
      .toBe("el número local de emergencias");
  });
});
