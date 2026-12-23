import { Router } from 'express';
import { storage } from '../storage';
import { z } from 'zod';
import { type AuthenticatedRequest } from '../middleware/requireAuth';
import { verifyPhysicianClientAccess } from '../services/procareAccessService';
import { clinicalFunctionNeedsLicense, LICENSE_REQUIRED_MESSAGE } from '../services/licenseGate';
import { handleOrgIsolationError } from '../lib/orgIsolation';

const router = Router();

// Validation schema for creating a physician report
const createPhysicianReportSchema = z.object({
  userId: z.string(),
  patientName: z.string().optional(),
  healthProfile: z.object({
    hasDiabetes: z.boolean(),
    diabetesType: z.string().optional(),
    allergies: z.array(z.string()),
    medicalConditions: z.array(z.string()),
    medications: z.array(z.string()),
    dietaryRestrictions: z.array(z.string()),
  }),
  mealPlan: z.array(z.object({
    name: z.string(),
    description: z.string(),
    slot: z.string().optional(),
    protein: z.number(),
    carbs: z.number(),
    fat: z.number(),
    kcal: z.number(),
    ingredients: z.array(z.string()),
    medicalBadges: z.array(z.object({
      type: z.string(),
      reason: z.string(),
    })).optional(),
  })),
  protocol: z.string().optional(),
  clinicalNotes: z.string().optional(),
});

/**
 * Uses the authenticated account by default. A different report owner is only
 * permitted for an active ProCare physician-client relationship.
 */
async function authorizeReportOwner(
  req: AuthenticatedRequest,
  res: any,
  requestedUserId: string,
): Promise<boolean> {
  const authenticatedUserId = req.authUser?.id;
  if (!authenticatedUserId) {
    res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    return false;
  }

  if (requestedUserId === authenticatedUserId) return true;

  try {
    if (await verifyPhysicianClientAccess(authenticatedUserId, requestedUserId)) {
      // Reports are a clinical function: a self-declared clinician needs a license.
      if (await clinicalFunctionNeedsLicense(authenticatedUserId, req.authUser?.professionalRole)) {
        res.status(403).json({ code: 'LICENSE_REQUIRED', error: LICENSE_REQUIRED_MESSAGE });
        return false;
      }
      return true;
    }
    res.status(403).json({ error: 'Not authorized to access this user\'s physician reports' });
    return false;
  } catch (error) {
    if (handleOrgIsolationError(error, res)) return false;
    console.error('[physician-reports] Authorization check failed:', error);
    res.status(503).json({ error: 'Authorization check failed. Please try again.' });
    return false;
  }
}

// POST /api/physician-reports - Create a new physician medical report
router.post('/', async (req, res) => {
  try {
    const reportData = createPhysicianReportSchema.parse(req.body);
    if (!await authorizeReportOwner(req as AuthenticatedRequest, res, reportData.userId)) {
      return;
    }
    const report = await storage.createPhysicianReport(reportData);
    
    res.json({
      success: true,
      report: {
        id: report.id,
        accessCode: report.accessCode,
        reportDate: report.reportDate,
      },
      // Generate shareable link
      shareableLink: `${req.protocol}://${req.get('host')}/physician-report/${report.accessCode}`,
    });
  } catch (error) {
    console.error('Error creating physician report:', error);
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: 'Invalid report data', details: error.errors });
    } else {
      res.status(500).json({ error: 'Failed to create physician report' });
    }
  }
});

// GET /api/physician-reports/view/:accessCode - View a physician report (public for doctors)
router.get('/view/:accessCode', async (req, res) => {
  try {
    const { accessCode } = req.params;
    const report = await storage.getPhysicianReport(accessCode);
    
    if (!report) {
      return res.status(404).json({ error: 'Report not found or expired' });
    }
    
    // Track view
    await storage.trackPhysicianReportView(accessCode);
    
    res.json(report);
  } catch (error) {
    console.error('Error fetching physician report:', error);
    res.status(500).json({ error: 'Failed to fetch report' });
  }
});

// GET /api/physician-reports/user/:userId - Get all reports for a user (private)
router.get('/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    if (!await authorizeReportOwner(req as AuthenticatedRequest, res, userId)) {
      return;
    }
    const reports = await storage.getUserPhysicianReports(userId);
    
    // Return summary info only (not full report data)
    const reportSummaries = reports.map(report => ({
      id: report.id,
      accessCode: report.accessCode,
      reportDate: report.reportDate,
      protocol: report.protocol,
      viewCount: report.viewCount,
      lastViewedAt: report.lastViewedAt,
      isActive: report.isActive,
    }));
    
    res.json(reportSummaries);
  } catch (error) {
    console.error('Error fetching user reports:', error);
    res.status(500).json({ error: 'Failed to fetch user reports' });
  }
});

// DELETE /api/physician-reports/:id - Deactivate a report
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const report = await storage.getPhysicianReportById(id);
    
    if (!report) {
      return res.status(404).json({ error: 'Report not found' });
    }

    const authenticatedUserId = (req as AuthenticatedRequest).authUser?.id;
    if (!authenticatedUserId) {
      return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    if (report.userId !== authenticatedUserId) {
      return res.status(403).json({ error: 'Not authorized to revoke this physician report' });
    }

    // Soft deletion must go through storage so it is persisted.
    const deactivated = await storage.deactivatePhysicianReport(id);
    if (!deactivated) {
      return res.status(404).json({ error: 'Report not found' });
    }
    
    res.json({ success: true, message: 'Report deactivated' });
  } catch (error) {
    console.error('Error deactivating report:', error);
    res.status(500).json({ error: 'Failed to deactivate report' });
  }
});

export default router;
