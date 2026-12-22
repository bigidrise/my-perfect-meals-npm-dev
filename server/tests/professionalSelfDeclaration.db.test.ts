/** Real onboarding SQL on a throwaway database: a license number establishes the role. */
import { drizzle } from "drizzle-orm/node-postgres";
import { disposablePostgres } from "./helpers/disposablePostgres";
import { runProfessionalOnboardingMigration } from "../db/migrations/runProfessionalOnboardingMigration";
import { runProfessionalDecisionMigration } from "../db/migrations/runProfessionalDecisionMigration";
import { professionalOnboardingRepository } from "../services/professionalOnboardingRepository";
import { createProfessionalOnboardingService } from "../services/professionalOnboardingService";
import { providerLicenseSql } from "../services/providerLicense";

let mockDb: any;
jest.mock("../db", () => ({ db: new Proxy({}, { get: (_t, key) => mockDb[key].bind(mockDb) }) }));
let pg: Awaited<ReturnType<typeof disposablePostgres>>;

beforeAll(async () => {
  pg = await disposablePostgres();
  await pg.client.query(`CREATE TABLE users (id varchar PRIMARY KEY, professional_role text, professional_category text,
    credential_type text, credential_body text, credential_number text, credential_year text)`);
  await pg.client.query("INSERT INTO users (id) VALUES ('doc')");
  mockDb = drizzle(pg.client);
  await runProfessionalOnboardingMigration(mockDb);
  await runProfessionalDecisionMigration(mockDb);
}, 90000);
afterAll(async () => { await pg?.close(); });

test("submitting a license number makes the account a physician and satisfies the license rule", async () => {
  const service = createProfessionalOnboardingService(professionalOnboardingRepository);
  const draft = (await service.resume("doc")).request!;
  const saved = (await service.update("doc", { revision: draft.revision, requestedRole: "physician",
    professionalCategory: "certified", credentialNumber: "TEST-0000", credentialBody: "IL" })).request!;
  const result = await service.submit("doc", { revision: saved.revision });
  expect(result).toMatchObject({ currentAuthorizedRole: "physician", request: { state: "approved" } });
  expect((await pg.client.query("SELECT professional_role, credential_number FROM users")).rows[0])
    .toEqual({ professional_role: "physician", credential_number: "TEST-0000" });
  await pg.client.query("CREATE TABLE studios (owner_user_id varchar, verification_status text)");
  await pg.client.query("INSERT INTO studios VALUES ('doc','pending')");
  const gate = await import("../services/licenseGate");
  expect(await gate.clinicalFunctionNeedsLicense("doc", "physician")).toBe(false);
  await pg.client.query("UPDATE users SET credential_number=NULL");
  expect(await gate.clinicalFunctionNeedsLicense("doc", "physician")).toBe(true);
  expect(await gate.clinicalFunctionNeedsLicense("doc", "trainer")).toBe(false);
  await pg.client.query("UPDATE users SET credential_number='TEST-0000'");
  const licensed = () => pg.client.query(`SELECT 1 FROM studios s WHERE ${providerLicenseSql("s")}`);
  expect((await licensed()).rowCount).toBe(1);
  await pg.client.query("UPDATE users SET professional_role='trainer'");
  expect((await licensed()).rowCount).toBe(0);
});
