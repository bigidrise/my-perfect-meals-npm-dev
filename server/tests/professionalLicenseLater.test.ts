/** Credential-free professional registration. In memory only. */
import { createProfessionalOnboardingService } from "../services/professionalOnboardingService";
import { professionalRequestMemory } from "./helpers/professionalRequestMemory";

test("a physician registers without credentials and cannot add them through onboarding", async () => {
  const memory = professionalRequestMemory();
  const service = createProfessionalOnboardingService(memory.repository);

  const draft = (await service.resume("account-a")).request!;
  const saved = (await service.update("account-a", {
    revision: draft.revision,
    requestedRole: "physician",
    professionalCategory: "certified",
    credentialNumber: "SYNTHETIC",
    credentialBody: "SYNTHETIC",
  })).request!;

  expect(saved.credentialNumber).toBeNull();
  expect(saved.credentialBody).toBeNull();

  const signedUp = await service.submit("account-a", { revision: saved.revision });

  expect(signedUp.currentAuthorizedRole).toBe("physician");
  expect(signedUp.request).toMatchObject({
    state: "approved",
    credentialNumber: null,
    credentialBody: null,
  });

  expect(memory.accounts.get("account-a")).toMatchObject({
    professionalRole: "physician",
    isProCare: false,
    trained: false,
  });

  await expect(service.update("account-a", {
    revision: signedUp.request!.revision,
    credentialNumber: "SYNTHETIC",
  })).rejects.toMatchObject({
    code: "REQUEST_ALREADY_SUBMITTED",
  });
});

test("legal agreements are mounted ahead of the router-wide subscription gate", () => {
  const routes = require("fs").readFileSync("server/routes.ts", "utf8");
  const legal = routes.indexOf('app.use("/api/legal", legalRoutes)');
  expect(legal).toBeGreaterThan(-1);
  expect(legal).toBeLessThan(routes.indexOf('app.use("/api", mealBoardsRoutes)'));
});
