/** A clinician can register without a license and supply it later. In memory only. */
import { createProfessionalOnboardingService } from "../services/professionalOnboardingService";
import { professionalRequestMemory } from "./helpers/professionalRequestMemory";

test("a physician gets the role at sign-up without a license and records it later", async () => {
  const memory = professionalRequestMemory();
  const service = createProfessionalOnboardingService(memory.repository);
  const draft = (await service.resume("account-a")).request!;
  const saved = (await service.update("account-a", { revision: draft.revision, requestedRole: "physician", professionalCategory: "certified" })).request!;
  const signedUp = await service.submit("account-a", { revision: saved.revision });
  expect(signedUp.currentAuthorizedRole).toBe("physician");

  const added = await service.update("account-a", { revision: signedUp.request!.revision, requestedRole: "trainer", credentialNumber: "TEST-0000", credentialBody: "IL" });
  expect(added.request).toMatchObject({ state: "approved", requestedRole: "physician", credentialNumber: "TEST-0000" });
  expect(memory.accounts.get("account-a")).toMatchObject({ professionalRole: "physician", credentialNumber: "TEST-0000", isProCare: false, trained: false });
  await expect(service.update("account-a", { revision: added.request!.revision, credentialNumber: "OTHER" }))
    .rejects.toMatchObject({ code: "REQUEST_ALREADY_SUBMITTED" });
});

test("legal agreements are mounted ahead of the router-wide subscription gate", () => {
  const routes = require("fs").readFileSync("server/routes.ts", "utf8");
  const legal = routes.indexOf('app.use("/api/legal", legalRoutes)');
  expect(legal).toBeGreaterThan(-1);
  expect(legal).toBeLessThan(routes.indexOf('app.use("/api", mealBoardsRoutes)'));
});
