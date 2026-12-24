/**
 * The only Jest files that may use a database, and only a verified isolated one.
 * Every other file is treated as mocked and cannot connect at all.
 */
module.exports = [
  "server/tests/authAttemptTracker.integration.test.ts",
  "server/tests/businessInviteResend.integration.test.ts",
  "server/tests/businessReJoin.integration.test.ts",
  "server/tests/clinicPilotEnrollment.integration.test.ts",
  "server/tests/emailIdentitySafety.test.ts",
  "server/tests/professionalAccountErasure.integration.test.ts",
  "server/tests/professionalCredentialReview.integration.test.ts",
  "server/tests/starchSlotE2E.route.test.ts",
  "server/tests/starchSlotReplacement.integration.test.ts",
  "server/tests/stripeOwnershipReconciliation.integration.test.ts",
];
