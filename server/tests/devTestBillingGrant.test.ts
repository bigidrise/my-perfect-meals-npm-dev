/** The harness's narrow exception to the Development billing write guard. */
const email = "devtest.abcd1234.primary@mpm-dev-test.invalid";
const insert = 'insert into "users" ("id", "email", "plan_lookup_key", "stripe_customer_id") values (default, $1, $2, default) returning "id"';
const originalEnv = { ...process.env };

function load(mode = "development") {
  process.env.NODE_ENV = mode;
  delete process.env.REPLIT_DEPLOYMENT;
  delete process.env.BILLING_SANDBOX_MODE;
  let modules: any;
  jest.isolateModules(() => {
    modules = {
      ...require("../services/developmentBillingWriteGuard"),
      ...require("../services/devTestBillingGrant"),
    };
  });
  return modules;
}
afterAll(() => { process.env = originalEnv; });

it("allows the exact disposable account only inside an authorized harness request", async () => {
  const m = load();
  const write = (sql = insert, values: unknown[] = [email, "mpm_ultimate"]) =>
    async () => m.assertNoDevelopmentBillingWrite(sql, values);
  await expect(m.runAsHarnessOperator("founder", () => m.withHarnessBillingGrant(email, write()))).resolves.toBeUndefined();
  // Email suffix alone, operator alone, and registration without an operator.
  await expect(write()()).rejects.toThrow();
  await expect(m.runAsHarnessOperator("founder", write())).rejects.toThrow();
  await expect(m.withHarnessBillingGrant(email, write())).rejects.toThrow();
});

it.each([
  ["another account", insert, ["customer@example.com", "mpm_ultimate"]],
  ["another disposable account", insert, ["devtest.ffff.primary@mpm-dev-test.invalid", "mpm_ultimate"]],
  ["a Stripe identifier", insert.replace("default) returning", "$3) returning"), [email, "mpm_ultimate", "cus_live"]],
  ["an update", 'update "users" set "plan_lookup_key" = $1 where "email" = $2', ["mpm_ultimate", email]],
  ["a delete", 'delete from "users" where "email" = $1', [email]],
  ["an upsert", insert.replace(' returning "id"', ' on conflict ("email") do update set "plan_lookup_key" = $2'), [email, "mpm_ultimate"]],
  ["a billing table", 'insert into "studio_billing" ("email") values ($1)', [email]],
  ["a second statement", insert + "; delete from users", [email, "mpm_ultimate"]],
])("still blocks %s during a grant", async (_label, sql, values) => {
  const m = load();
  await expect(m.runAsHarnessOperator("founder", () => m.withHarnessBillingGrant(email,
    async () => m.assertNoDevelopmentBillingWrite(sql, values)))).rejects.toThrow();
});

it("grants nothing outside local Development", () => {
  const m = load();
  process.env.REPLIT_DEPLOYMENT = "1";
  return expect(m.runAsHarnessOperator("founder", () => m.withHarnessBillingGrant(email,
    async () => m.assertNoDevelopmentBillingWrite(insert, [email, "mpm_ultimate"])))).rejects.toThrow();
});

const owned = [{ id: "u1", email }];
const removeUser = 'delete from "users" where "users"."id" = $1';
const removeBusinesses = 'delete from "businesses" where "businesses"."owner_user_id" in ($1, $2)';

it("allows reset to delete only the verified disposable accounts", async () => {
  const m = load();
  const run = (sql: string, values: unknown[], accounts = owned) =>
    m.runAsHarnessOperator("founder", () => m.withHarnessDeletionGrant(accounts,
      async () => m.assertNoDevelopmentBillingWrite(sql, values)));
  await expect(run(removeUser, ["u1"])).resolves.toBeUndefined();
  await expect(run(removeBusinesses, ["u1", "u1"])).resolves.toBeUndefined();
  await expect(run(removeUser, ["someone-else"])).rejects.toThrow();
  await expect(run(removeBusinesses, ["u1", "someone-else"])).rejects.toThrow();
  await expect(run('delete from "users"', [])).rejects.toThrow();
  await expect(run(removeUser + " or true", ["u1"])).rejects.toThrow();
  await expect(run('delete from "subscriptions" where "user_id" = $1', ["u1"])).rejects.toThrow();
  await expect(run(removeUser, ["u1"], [{ id: "u1", email: "customer@example.com" }])).rejects.toThrow();
  await expect(m.withHarnessDeletionGrant(owned,
    async () => m.assertNoDevelopmentBillingWrite(removeUser, ["u1"]))).rejects.toThrow();
});
