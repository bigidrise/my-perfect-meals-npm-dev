jest.mock("../db", () => ({ db: {} }));
import { createProfessionalAccessProvisioner } from "../services/professionalAccessProvisioning";

function setup(overrides: Record<string, unknown> = {}) {
  const facts = { role: "physician" as string | null, isProCare: false, demo: false, pending: false, agreements: true, entitled: true, ...overrides };
  const enable = jest.fn(async () => undefined);
  const agreements = jest.fn(async () => facts.agreements);
  const provision = createProfessionalAccessProvisioner({
    account: async id => ({ id, professionalRole: facts.role, isProCare: facts.isProCare }),
    demoRestricted: async () => facts.demo,
    credentialReviewPending: async () => facts.pending,
    agreementsCurrent: agreements,
    entitled: async () => facts.entitled,
    enable,
  });
  return { provision, enable, agreements };
}

test.each(["physician", "trainer"])("a fully qualified %s is provisioned with their own agreement flow", async role => {
  const t = setup({ role });
  await expect(t.provision("u1")).resolves.toBe(true);
  expect(t.enable).toHaveBeenCalledWith("u1");
  expect(t.agreements).toHaveBeenCalledWith("u1", role === "physician" ? "physician" : "professional");
});

test.each([
  ["no professional role", { role: null }],
  ["business identity", { role: "business" }],
  ["already provisioned", { isProCare: true }],
  ["demonstration account", { demo: true }],
  ["unverified license", { pending: true }],
  ["missing agreements", { agreements: false }],
  ["no entitlement", { entitled: false }],
])("%s is never provisioned", async (_label, facts) => {
  const t = setup(facts);
  await expect(t.provision("u1")).resolves.toBe(false);
  expect(t.enable).not.toHaveBeenCalled();
});
