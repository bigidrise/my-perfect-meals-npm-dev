/**
 * Test-send tools: the Development project only (never customer Production),
 * and only for a signed-in administrator who passed the admin MFA policy.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { isDevelopmentProject } from "../bootstrap/developmentEnvironmentGate";
import { requireAdmin } from "./requireAdmin";
import { requireAuth } from "./requireAuth";

function developmentProjectOnly(_req: Request, res: Response, next: NextFunction) {
  if (!isDevelopmentProject(process.env)) return res.status(404).json({ error: "Not found" });
  next();
}

export const developmentTestOnly: RequestHandler[] = [developmentProjectOnly, requireAuth, requireAdmin];
