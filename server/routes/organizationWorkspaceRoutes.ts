import { Router } from "express";
import {
  discoverAuthorizedWorkspaces,
  persistWorkspaceSelection,
  resolveActiveWorkspace,
  WorkspaceContextError,
} from "../services/organizationWorkspaceService";
import { getStudioAccessStatus, getWorkspaceAvailability } from "../services/workspaceAvailabilityService";
import { getOrganizationAccessStatus } from "../services/organizationAccessStatus";
import Stripe from "../services/isolatedStripeClient";
import { requireAuth } from "../middleware/requireAuth";
import { provisionProfessionalAccess } from "../services/professionalAccessProvisioning";
import { assertStripeBillingOwnership, getStripeKeyMode } from "../services/stripeRuntimePolicy";
import { changeStudioRenewal, StudioBillingReviewError } from "../services/studioRenewalService";
import {
  changeOrganizationRenewal,
  OrganizationBillingReviewError,
} from "../services/organizationBillingLifecycleService";
import { changeStudioAddonAttachment, StudioAddonAttachmentError } from "../services/studioAddonAttachment";
import { changeOrganizationOwnerAttachment, OrganizationOwnerAttachmentError } from "../services/organizationOwnerAttachment";
import {
  listArchivedOrganizationIds,
  OrganizationArchiveUnavailableError,
  setOrganizationArchived,
} from "../services/organizationArchiveService";
import { resolveStripeRedirectOrigin } from "../services/stripeRedirectOrigin";

const router = Router();

router.get("/availability", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  try {
    const availability = await getWorkspaceAvailability((req as any).authUser.id);
    return res.json({ availability });
  } catch (error) {
    console.error("[workspace-availability] error:", error);
    return res.status(500).json({ error: "Could not load workspace availability." });
  }
});

router.get("/studio-access", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate");
  try {
    const userId = (req as any).authUser.id;
    // Finishes provisioning for an already-qualified professional, whichever of
    // approval, agreements or entitlement was completed last.
    await provisionProfessionalAccess(userId)
      .catch(error => console.error("[studio-access] provisioning skipped:", error));
    return res.json({ studioAccess: await getStudioAccessStatus(userId) });
  } catch (error) {
    console.error("[studio-access] error:", error);
    return res.status(500).json({ error: "Could not load Studio access." });
  }
});

router.post("/studio-access/addon/:action", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.params.action !== "disconnect" && req.params.action !== "reconnect") {
    return res.status(404).json({ error: "Unknown Studio action." });
  }
  try {
    const studio = await changeStudioAddonAttachment((req as any).authUser.id, req.params.action);
    return res.json({ studio });
  } catch (error) {
    if (error instanceof StudioAddonAttachmentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("[studio-addon] unable to change attachment", error);
    return res.status(503).json({ error: "Unable to verify Studio access right now. No change was confirmed." });
  }
});

router.post("/studio-access/:action", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.params.action !== "end" && req.params.action !== "keep") {
    return res.status(404).json({ error: "Unknown Studio action." });
  }
  const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
  // The running Development app must not operate on live Production billing,
  // even if a shared environment accidentally configures an owner override.
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" ||
    process.env.REPLIT_DEPLOYMENT === "true";
  if (process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED !== "true" || !stripeKey ||
      (!deployed && getStripeKeyMode(stripeKey) !== "TEST")) {
    return res.status(503).json({ error: "Studio billing changes are not available." });
  }
  try {
    assertStripeBillingOwnership(stripeKey);
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-10-29.clover" });
    const billing = await changeStudioRenewal({
      userId: (req as any).authUser.id,
      action: req.params.action,
      stripe,
    });
    return res.json({ billing });
  } catch (error) {
    if (error instanceof StudioBillingReviewError) {
      return res.status(409).json({ error: error.message, code: "STUDIO_BILLING_NEEDS_REVIEW" });
    }
    console.error("[studio-renewal] unable to verify requested change", error);
    return res.status(503).json({
      error: "Unable to confirm the Studio renewal change. Please refresh before trying again.",
    });
  }
});

router.get("/organization-access", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store, no-cache, must-revalidate");
  try {
    return res.json({ organizationAccess: await getOrganizationAccessStatus((req as any).authUser.id) });
  } catch (error) {
    console.error("[organization-access] error:", error);
    return res.status(500).json({ error: "Could not load Organization access." });
  }
});

router.post("/organization-access/:businessId/addon/:action", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const { businessId, action } = req.params;
  if (action !== "disconnect" && action !== "reconnect") {
    return res.status(404).json({ error: "Unknown Organization action." });
  }
  try {
    const attachment = await changeOrganizationOwnerAttachment(
      (req as any).authUser.id, businessId, action,
    );
    return res.json({ attachment });
  } catch (error) {
    if (error instanceof OrganizationOwnerAttachmentError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("[organization-attachment] unable to change owner attachment", error);
    return res.status(503).json({ error: "Unable to verify Organization access. No change was confirmed." });
  }
});

import {
  authorizeOrganizationProContinuation,
  reconcilePersonalSetupAuthorizationForUser,
  withdrawOrganizationContinuationTransition,
  OrganizationProTransitionError,
} from "../services/organizationProTransitionExecutionService";

router.post("/organization-access/:businessId/pro-continuation", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const { businessId } = req.params;
  const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" ||
    process.env.REPLIT_DEPLOYMENT === "true";
  if (process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED !== "true" || !stripeKey ||
      (!deployed && getStripeKeyMode(stripeKey) !== "TEST")) {
    return res.status(503).json({ error: "Organization billing changes are not available." });
  }
  try {
    assertStripeBillingOwnership(stripeKey);
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-10-29.clover" });
    const originHeader = req.get("origin");
    const requestOrigin = originHeader && /^https?:\/\//.test(originHeader)
      ? originHeader
      : `https://${req.get("host") || "myperfectmeals.com"}`;
    const originUrl =
      process.env.BILLING_SANDBOX_MODE === "true" &&
      process.env.REPLIT_DEPLOYMENT !== "1" &&
      process.env.REPLIT_DEPLOYMENT !== "true"
        ? resolveStripeRedirectOrigin(process.env, requestOrigin)
        : requestOrigin;
    const requestedTargetPlan =
      req.body?.targetPlanKey === "mpm_basic" ? "mpm_basic" : "mpm_premium";
    const result = await authorizeOrganizationProContinuation({
      userId: (req as any).authUser.id,
      businessId,
      originUrl,
      targetPlanKey: requestedTargetPlan,
      explicitConsent: req.body?.explicitConsent === true,
      acknowledgedPriceUsd: Number(req.body?.acknowledgedPriceUsd),
      acknowledgedEffectiveAt:
        typeof req.body?.acknowledgedEffectiveAt === "string"
          ? req.body.acknowledgedEffectiveAt
          : null,
      stripe,
    });
    return res.json({ transition: result });
  } catch (error) {
    if (error instanceof OrganizationProTransitionError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error("[organization-pro-continuation] error:", error);
    return res.status(503).json({
      error: "Unable to schedule continuing membership right now. No charge was made.",
    });
  }
});

router.post("/organization-access/:businessId/continuation/withdraw", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const { businessId } = req.params;
  try {
    const result = await withdrawOrganizationContinuationTransition({
      userId: (req as any).authUser.id,
      businessId,
    });
    return res.json({ withdrawn: result.withdrawnCount > 0, withdrawnCount: result.withdrawnCount });
  } catch (error) {
    console.error("[organization-continuation/withdraw] error:", error);
    return res.status(503).json({ error: "Unable to update continuing membership right now." });
  }
});

router.post("/organization-pro-continuation/reconcile", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const transitionId = typeof req.body?.transitionId === "string" ? req.body.transitionId.trim() : "";
  const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : null;
  if (!transitionId) {
    return res.status(400).json({ error: "transitionId is required." });
  }
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" || process.env.REPLIT_DEPLOYMENT === "true";
  if (!stripeKey || (!deployed && getStripeKeyMode(stripeKey) !== "TEST")) {
    return res.status(503).json({ error: "Billing verification is unavailable in this environment." });
  }
  try {
    assertStripeBillingOwnership(stripeKey);
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-10-29.clover" });
    const result = await reconcilePersonalSetupAuthorizationForUser({
      userId: (req as any).authUser.id,
      transitionId,
      sessionId,
      stripe,
    });
    return res.json({ reconciliation: result });
  } catch (error) {
    if (error instanceof OrganizationProTransitionError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    console.error("[organization-pro-continuation/reconcile] error:", error);
    return res.status(503).json({ error: "Unable to verify Pro continuation authorization right now." });
  }
});

router.post("/organization-access/:businessId/:action", requireAuth, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  const { businessId, action } = req.params;
  if (action !== "end" && action !== "keep") {
    return res.status(404).json({ error: "Unknown Organization action." });
  }
  const stripeKey = process.env.STRIPE_SECRET_KEY ?? "";
  const deployed = process.env.REPLIT_DEPLOYMENT === "1" ||
    process.env.REPLIT_DEPLOYMENT === "true";
  if (process.env.SERVICE_BILLING_SNAPSHOTS_ENABLED !== "true" || !stripeKey ||
      (!deployed && getStripeKeyMode(stripeKey) !== "TEST")) {
    return res.status(503).json({ error: "Organization billing changes are not available." });
  }
  try {
    assertStripeBillingOwnership(stripeKey);
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-10-29.clover" });
    const billing = await changeOrganizationRenewal({
      ownerUserId: (req as any).authUser.id,
      businessId,
      action,
      stripe,
    });
    return res.json({ billing });
  } catch (error) {
    if (error instanceof OrganizationBillingReviewError) {
      return res.status(409).json({
        error: error.message,
        code: "ORGANIZATION_BILLING_NEEDS_REVIEW",
      });
    }
    console.error("[organization-renewal] unable to verify requested change", error);
    return res.status(503).json({
      error: "Unable to confirm the Organization renewal change. Please refresh before trying again.",
    });
  }
});

router.get("/archived", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    return res.json(await listArchivedOrganizationIds((req as any).authUser.id));
  } catch (error) {
    return handleWorkspaceError(res, error);
  }
});

const ORGANIZATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post("/organizations/:organizationId/:action", requireAuth, async (req, res) => {
  const { organizationId, action } = req.params;
  if ((action !== "archive" && action !== "restore") || !ORGANIZATION_ID.test(organizationId)) {
    return res.status(404).json({ error: "Unknown Organization action." });
  }
  try {
    await setOrganizationArchived((req as any).authUser.id, organizationId, action === "archive");
    return res.json({ organizationId, archived: action === "archive" });
  } catch (error) {
    if (error instanceof OrganizationArchiveUnavailableError) {
      return res.status(503).json({ error: "Archiving is not available yet." });
    }
    return handleWorkspaceError(res, error);
  }
});

function sessionSelection(req: any) {
  const organizationId = req.session?.activeOrganizationId;
  const locationId = req.session?.activeLocationId;
  return typeof organizationId === "string" && typeof locationId === "string"
    ? { organizationId, locationId }
    : null;
}

function handleWorkspaceError(res: any, error: unknown) {
  if (error instanceof WorkspaceContextError) {
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  console.error("[organization-workspace] error:", error);
  return res.status(500).json({ error: "Server error." });
}

router.get("/options", async (req, res) => {
  try {
    const organizations = await discoverAuthorizedWorkspaces(
      (req as any).authUser.id,
    );
    return res.json({ organizations });
  } catch (error) {
    return handleWorkspaceError(res, error);
  }
});

router.get("/active", async (req, res) => {
  try {
    const context = await resolveActiveWorkspace(
      (req as any).authUser.id,
      sessionSelection(req),
    );
    const { availableWorkspaces: _availableWorkspaces, ...workspace } = context;
    req.session.activeOrganizationId = context.organizationId;
    req.session.activeLocationId = context.locationId;
    return res.json({ workspace });
  } catch (error) {
    if (
      error instanceof WorkspaceContextError
      && error.code === "INVALID_WORKSPACE_SELECTION"
    ) {
      delete req.session.activeOrganizationId;
      delete req.session.activeLocationId;
    }
    return handleWorkspaceError(res, error);
  }
});

router.post("/select", async (req, res) => {
  const organizationId =
    typeof req.body?.organizationId === "string" ? req.body.organizationId : "";
  const locationId =
    typeof req.body?.locationId === "string" ? req.body.locationId : "";
  if (!organizationId || !locationId) {
    return res.status(400).json({
      error: "organizationId and locationId are required.",
      code: "WORKSPACE_SELECTION_REQUIRED",
    });
  }

  try {
    const context = await persistWorkspaceSelection(
      (req as any).authUser.id,
      organizationId,
      locationId,
    );
    req.session.activeOrganizationId = context.organizationId;
    req.session.activeLocationId = context.locationId;
    return res.json({ workspace: context });
  } catch (error) {
    return handleWorkspaceError(res, error);
  }
});

export default router;