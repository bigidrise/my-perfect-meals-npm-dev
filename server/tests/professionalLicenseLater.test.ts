/** A clinician can register without a license and supply it later. In memory only. */
import { createProfessionalOnboardingService } from "../services/professionalOnboardingService";
import { professionalRequestMemory } from "./helpers/professionalRequestMemory";

test("license added later establishes the role only once both details exist", async () => {
  const memory = professionalRequestMemory();
  const service = createProfessionalOnboardingService(memory.repository);
  const draft = (await service.resume("account-a")).request!;
  const first = (await service.update("account-a", { revision: draft.revision, requestedRole: "physician", professionalCategory: "certified" })).request!;
  const waiting = await service.submit("account-a", { revision: first.revision });
  expect(waiting.currentAuthorizedRole).toBeNull();

  const added = await service.update("account-a", { revision: waiting.request!.revision, credentialNumber: "TEST-0000", credentialBody: "IL" });
  expect(added.request!.state).toBe("draft");
  expect(memory.accounts.get("account-a")!.professionalRole).toBeNull();

  const done = await service.submit("account-a", { revision: added.request!.revision });
  expect(done.currentAuthorizedRole).toBe("physician");
  expect(memory.accounts.get("account-a")).toMatchObject({ isProCare: false, trained: false, legal: [] });
});

test("a submitted request with complete details stays read-only", async () => {
  const memory = professionalRequestMemory();
  memory.accounts.get("account-a")!.professionalRole = "business";
  const service = createProfessionalOnboardingService(memory.repository);
  const draft = (await service.resume("account-a")).request!;
  const saved = (await service.update("account-a", { revision: draft.revision, requestedRole: "physician", professionalCategory: "certified" })).request!;
  const sent = (await service.submit("account-a", { revision: saved.revision })).request!;
  await expect(service.update("account-a", { revision: sent.revision, credentialNumber: "TEST-0000" }))
    .rejects.toMatchObject({ code: "REQUEST_ALREADY_SUBMITTED" });
});

test("legal agreements are mounted ahead of the router-wide subscription gate", () => {
  const routes = require("fs").readFileSync("server/routes.ts", "utf8");
  const legal = routes.indexOf('app.use("/api/legal", legalRoutes)');
  expect(legal).toBeGreaterThan(-1);
  expect(legal).toBeLessThan(routes.indexOf('app.use("/api", mealBoardsRoutes)'));
});
