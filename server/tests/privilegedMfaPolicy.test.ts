import { isMfaSkippedForDevelopmentWorkspace, requiresPrivilegedMfa } from "../lib/privilegedMfaPolicy";

describe("central privileged MFA policy", () => {
  it.each([
    "bigidrise@gmail.com",
    " BIGIDRISE@gmail.com ",
  ])("requires MFA for the designated account: %s", (email) => {
    expect(requiresPrivilegedMfa({ email })).toBe(true);
  });

  it.each([
    null,
    "",
    "pepper.totten@yahoo.com",
    "admin@myperfectmeals.com",
    "trainer@myperfectmeals.com",
  ])("does not require MFA for any other account: %s", (email) => {
    expect(requiresPrivilegedMfa({ email })).toBe(false);
  });
});
describe("Development workspace MFA exception", () => {
  const dev = { NODE_ENV: "development", REPL_ID: "dev-repl", DEV_MFA_SKIP_REPL_ID: "dev-repl" };

  it("applies only in the named Development workspace", () => {
    expect(isMfaSkippedForDevelopmentWorkspace(dev)).toBe(true);
  });

  it.each([
    { NODE_ENV: "production" },
    { REPLIT_DEPLOYMENT: "1" },
    { REPL_ID: "another-workspace" },
    { REPL_ID: undefined },
    { DEV_MFA_SKIP_REPL_ID: undefined },
  ])("keeps MFA required: %o", (override) => {
    expect(isMfaSkippedForDevelopmentWorkspace({ ...dev, ...override })).toBe(false);
  });
});
