import { readFileSync } from "node:fs";
import { MPM_CAPABILITIES, getCapabilitiesForUser } from "../services/coaching/capabilityRegistry";
import { COACH_DESTINATIONS } from "../../shared/coaching/navigation";

const routes = [...readFileSync("client/src/components/Router.tsx", "utf8").matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]);
const offered = getCapabilitiesForUser(["pregnancy", "anti_inflam", "diabetic", "glp1", "athlete", "procare"] as any, true);

it("offers the assistant only real pages", () => {
  expect(offered.map(cap => cap.route.split("?")[0]).filter(route => !routes.includes(route))).toEqual([]);
});

it("uses the approved destinations for the corrected entries", () => {
  const route = (id: string) => MPM_CAPABILITIES.find(cap => cap.id === id)!.route;
  expect(route("meal_builder")).toBe(COACH_DESTINATIONS.meal_builders.route);
  expect(route("macro_logger")).toBe(COACH_DESTINATIONS.my_biometrics.route);
  expect(route("smart_scan")).toBe(COACH_DESTINATIONS.product_scan.route);
});

it("keeps but never offers check-in or paused pregnancy coaching", () => {
  for (const id of ["daily_checkin", "pregnancy_coach"]) {
    expect(MPM_CAPABILITIES.some(cap => cap.id === id)).toBe(true);
    expect(offered.some(cap => cap.id === id)).toBe(false);
  }
});

it("does not tell members to scan barcodes", () => {
  const text = readFileSync("server/services/coaching/platformHelpKnowledge.ts", "utf8");
  expect(text).not.toMatch(/barcode scan(?!ning is)|barcode lookup|voice, barcode/i);
});
