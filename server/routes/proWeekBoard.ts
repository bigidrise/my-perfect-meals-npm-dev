import { Router, Request, Response } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { requireBoardAccess, BoardAccessRequest } from "../middleware/requireBoardAccess";
import { getWeekStartISO, isValidISODate } from "../utils/week";
import { getUserTimezoneStrict, todayInTimezone } from "../services/nutritionDayService";
import { getWeekBoard, upsertWeekBoard } from "../data/weekBoardsRepo";
import { processMealImageForSave } from "../services/imageLifecycle";
import { logActivityFireAndForget } from "../services/activityLog";
import { pushToUser } from "../services/pushNotify";

type WeekBoard = {
  id: string;
  version: number;
  lists: { breakfast: any[]; lunch: any[]; dinner: any[]; snacks: any[]; meal4: any[]; meal5: any[]; meal6: any[] };
  meta: { createdAt: string; lastUpdatedAt: string };
};

function getOrCreateWeek(weekStartISO: string): WeekBoard {
  return {
    id: `week-${weekStartISO}`,
    version: 1,
    lists: { breakfast: [], lunch: [], dinner: [], snacks: [], meal4: [], meal5: [], meal6: [] },
    meta: {
      createdAt: new Date().toISOString(),
      lastUpdatedAt: new Date().toISOString(),
    },
  };
}

function normalizeBoard(raw: any): any {
  const base = raw ?? {};
  const lists = base.lists ?? {};

  const normalizeMealArray = (arr: any): any[] => {
    if (!Array.isArray(arr)) return [];
    return arr.map((m: any, idx: number) => ({
      id: String(m?.id ?? `m-${idx}`),
      title: String(m?.title ?? "Untitled"),
      servings: Number(m?.servings ?? 1),
      ingredients: Array.isArray(m?.ingredients)
        ? m.ingredients.map((i: any) => ({
            item: String(i?.item ?? i?.name ?? ""),
            amount: String(i?.amount ?? i?.quantity ?? ""),
            unit: String(i?.unit ?? ""),
          }))
        : [],
      instructions:
        typeof m?.instructions === "string"
          ? m.instructions
          : Array.isArray(m?.instructions)
            ? m.instructions.map((s: any) => String(s))
            : [],
      nutrition: {
        calories: Number(m?.nutrition?.calories ?? m?.calories ?? 0),
        protein: Number(m?.nutrition?.protein ?? m?.protein ?? 0),
        carbs: Number(m?.nutrition?.carbs ?? m?.carbs ?? 0),
        fat: Number(m?.nutrition?.fat ?? m?.fat ?? 0),
      },
      badges: Array.isArray(m?.badges) ? m.badges.map(String) : undefined,
      technique: m?.technique ? String(m.technique) : undefined,
      cuisine: m?.cuisine ? String(m.cuisine) : undefined,
      orderIndex: typeof m?.orderIndex === "number" ? m.orderIndex : undefined,
      name: m?.name ? String(m.name) : undefined,
      description: m?.description ? String(m.description) : undefined,
      imageUrl: m?.imageUrl ? String(m.imageUrl) : undefined,
      cookingTime: m?.cookingTime ? String(m.cookingTime) : undefined,
      difficulty: m?.difficulty ? String(m.difficulty) : undefined,
      medicalBadges: Array.isArray(m?.medicalBadges)
        ? m.medicalBadges
        : undefined,

      // Diabetic Meal Memory — BGL context stamped at meal birth, must survive round-trip
      diabeticMemory: (m?.diabeticMemory && typeof m.diabeticMemory === 'object') ? m.diabeticMemory : undefined,
    }));
  };

  const normalized: any = {
    id: base.id ?? "default",
    version: Number(base.version ?? 1),
    lists: {
      breakfast: normalizeMealArray(lists.breakfast),
      lunch: normalizeMealArray(lists.lunch),
      dinner: normalizeMealArray(lists.dinner),
      snacks: normalizeMealArray(lists.snacks),
      meal4: normalizeMealArray(lists.meal4),
      meal5: normalizeMealArray(lists.meal5),
      meal6: normalizeMealArray(lists.meal6),
    },
    meta: {
      ...(base.meta ?? {}),
      createdAt: base.meta?.createdAt ?? new Date().toISOString(),
      lastUpdatedAt: base.meta?.lastUpdatedAt ?? new Date().toISOString(),
    },
  };

  if (base.days && typeof base.days === "object") {
    normalized.days = {};
    for (const [dateKey, dayVal] of Object.entries(base.days as Record<string, any>)) {
      normalized.days[dateKey] = {
        breakfast: normalizeMealArray(dayVal?.breakfast),
        lunch: normalizeMealArray(dayVal?.lunch),
        dinner: normalizeMealArray(dayVal?.dinner),
        snacks: normalizeMealArray(dayVal?.snacks),
        meal4: normalizeMealArray(dayVal?.meal4),
        meal5: normalizeMealArray(dayVal?.meal5),
        meal6: normalizeMealArray(dayVal?.meal6),
      };
    }
  }

  return normalized;
}

async function processAllMealImagesForSave(
  board: any
): Promise<{ board: any; imagesProcessed: number; imagesPending: number }> {
  let imagesProcessed = 0;
  let imagesPending = 0;

  const processMeals = async (meals: any[]) => {
    for (const meal of meals) {
      if (meal.imageUrl) {
        try {
          const mealName = meal.title || meal.name || 'Meal';
          // Guard: strip base64 data URIs before the lifecycle gate — client-side
          // localStorage may cache meals with raw base64 before the permanent URL
          // is available.  Null it out here so the meal saves with no image rather
          // than producing a lifecycle_violation ERROR log.
          const rawProMealImageUrl: string = meal.imageUrl;
          if (rawProMealImageUrl.startsWith("data:")) {
            console.warn(
              `[proWeekBoard/processAllMealImagesForSave] Stripped base64 imageUrl for "${mealName}" — client sent stale localStorage data`,
            );
            meal.imageUrl = undefined;
            imagesPending++;
            continue;
          }
          const result = await processMealImageForSave(meal.imageUrl, mealName);
          if (result.ingestionAttempted && result.imageUrl) {
            meal.imageUrl = result.imageUrl;
            imagesProcessed++;
          } else if (result.imagePending) {
            imagesPending++;
          }
        } catch {
          imagesPending++;
        }
      }
    }
  };

  if (board.lists) {
    await processMeals(board.lists.breakfast || []);
    await processMeals(board.lists.lunch || []);
    await processMeals(board.lists.dinner || []);
    await processMeals(board.lists.snacks || []);
    await processMeals(board.lists.meal4 || []);
    await processMeals(board.lists.meal5 || []);
    await processMeals(board.lists.meal6 || []);
  }

  if (board.days) {
    for (const dayVal of Object.values(board.days as Record<string, any>)) {
      await processMeals(dayVal?.breakfast || []);
      await processMeals(dayVal?.lunch || []);
      await processMeals(dayVal?.dinner || []);
      await processMeals(dayVal?.snacks || []);
      await processMeals(dayVal?.meal4 || []);
      await processMeals(dayVal?.meal5 || []);
      await processMeals(dayVal?.meal6 || []);
    }
  }

  return { board, imagesProcessed, imagesPending };
}

const router = Router();

/** Read-only calendar context for an authorized nutrition owner. */
router.get(
  "/clients/:clientId/calendar-context",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const { clientUserId } = (req as BoardAccessRequest).boardAccess!;
      const timezone = await getUserTimezoneStrict(clientUserId);
      const todayISO = todayInTimezone(timezone);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({
        timezone,
        todayISO,
        weekStartISO: getWeekStartISO(todayISO, timezone),
      });
    } catch (error) {
      console.error("Pro calendar context error:", error);
      return res.status(500).json({ error: "Failed to load calendar context" });
    }
  }
);


router.get(
  "/week-boards/:clientId/current-week",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const access = (req as BoardAccessRequest).boardAccess!;
      const clientUserId = access.clientUserId;
      const weekStartISO = getWeekStartISO(undefined, await getUserTimezoneStrict(clientUserId));
      const builderType = (req.query.bt as string | undefined) || (req.query.ns as string | undefined) || '';

      let board = await getWeekBoard(clientUserId, weekStartISO, builderType);
      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(clientUserId, weekStartISO, board, builderType);
      }

      return res.json({ weekStartISO, week: normalizeBoard(board), source: "db" });
    } catch (error) {
      console.error("Pro week board GET current-week error:", error);
      return res.status(500).json({ error: "Failed to load week board" });
    }
  }
);

router.get(
  "/week-board/:clientId/:weekStartISO",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const access = (req as BoardAccessRequest).boardAccess!;
      const clientUserId = access.clientUserId;
      const { weekStartISO } = req.params;
      const builderType = (req.query.bt as string | undefined) || (req.query.ns as string | undefined) || '';

      if (!isValidISODate(weekStartISO)) {
        return res.status(400).json({ error: "Invalid weekStartISO format (YYYY-MM-DD)" });
      }

      let board = await getWeekBoard(clientUserId, weekStartISO, builderType);
      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(clientUserId, weekStartISO, board, builderType);
      }

      return res.json({ weekStartISO, week: normalizeBoard(board), source: "db" });
    } catch (error) {
      console.error("Pro week board GET by date error:", error);
      return res.status(500).json({ error: "Failed to load week board" });
    }
  }
);

router.get(
  "/weekly-board/:clientId",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const access = (req as BoardAccessRequest).boardAccess!;
      const clientUserId = access.clientUserId;
      const weekParam = req.query.week as string | undefined;
      const weekStartISO = weekParam && isValidISODate(weekParam)
        ? weekParam
        : getWeekStartISO(undefined, await getUserTimezoneStrict(clientUserId));
      const builderType = (req.query.bt as string | undefined) || (req.query.ns as string | undefined) || '';

      let board = await getWeekBoard(clientUserId, weekStartISO, builderType);
      let source = "db";

      if (!board) {
        board = getOrCreateWeek(weekStartISO);
        await upsertWeekBoard(clientUserId, weekStartISO, board, builderType);
        source = "seed";
      }

      return res.json({ weekStartISO, week: normalizeBoard(board), source });
    } catch (error) {
      console.error("Pro weekly-board GET error:", error);
      return res.status(500).json({ error: "Failed to load weekly board" });
    }
  }
);

router.put(
  "/week-board/:clientId/:weekStartISO",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const access = (req as BoardAccessRequest).boardAccess!;
      const clientUserId = access.clientUserId;
      const { weekStartISO } = req.params;
      const builderType = (req.query.bt as string | undefined) || (req.query.ns as string | undefined) || '';

      if (!isValidISODate(weekStartISO)) {
        return res.status(400).json({ error: "Invalid weekStartISO format (YYYY-MM-DD)" });
      }

      const incoming = normalizeBoard(req.body?.week ?? req.body);

      const {
        board: processedBoard,
        imagesProcessed,
        imagesPending,
      } = await processAllMealImagesForSave(incoming);

      if (imagesProcessed > 0) {
        console.log(
          `Pro: Processed ${imagesProcessed} images (${imagesPending} pending) for client ${clientUserId} week ${weekStartISO}`
        );
      }

      const now = new Date().toISOString();
      const existingBoard = await getWeekBoard(clientUserId, weekStartISO, builderType);
      const saved: WeekBoard = {
        ...processedBoard,
        id: `week-${weekStartISO}`,
        meta: {
          ...existingBoard?.meta,
          ...processedBoard.meta,
          createdAt: existingBoard?.meta?.createdAt ?? now,
          lastUpdatedAt: now,
          providerUpdatedAt: now,
        },
      };

      await upsertWeekBoard(clientUserId, weekStartISO, saved, builderType);

      // Publish to default (patient-facing) namespace so the patient's
      // WeeklyMealBoard always reflects the latest provider plan.
      if (builderType) {
        await upsertWeekBoard(clientUserId, weekStartISO, saved, '');
      }

      logActivityFireAndForget(
        access.proUserId,
        clientUserId,
        "board_updated",
        "weekly_board",
        `week-${weekStartISO}`,
        { weekStartISO, builderType, imagesProcessed, imagesPending, updatedBy: "pro" }
      );

      pushToUser(clientUserId, {
        title: "Your coach updated your meal plan",
        body: "Your weekly meal board has been updated. Tap to review.",
        url: "/weekly",
      });

      return res.json({
        weekStartISO,
        week: normalizeBoard(saved),
        source: "db",
        imagesProcessed,
        imagesPending,
      });
    } catch (error) {
      console.error("Pro week board PUT error:", error);
      return res.status(500).json({ error: "Failed to save week board" });
    }
  }
);

router.put(
  "/weekly-board/:clientId",
  requireAuth,
  requireBoardAccess,
  async (req: Request, res: Response) => {
    try {
      const access = (req as BoardAccessRequest).boardAccess!;
      const clientUserId = access.clientUserId;
      const weekParam = req.query.week as string | undefined;
      const weekStartISO = weekParam && isValidISODate(weekParam)
        ? weekParam
        : getWeekStartISO(undefined, await getUserTimezoneStrict(clientUserId));
      const builderType = (req.query.bt as string | undefined) || (req.query.ns as string | undefined) || '';

      const incoming = normalizeBoard(req.body?.week ?? req.body);

      const {
        board: processedBoard,
        imagesProcessed,
        imagesPending,
      } = await processAllMealImagesForSave(incoming);

      if (imagesProcessed > 0) {
        console.log(
          `Pro: Processed ${imagesProcessed} images (${imagesPending} pending) for client ${clientUserId} weekly board ${weekStartISO}`
        );
      }

      const now = new Date().toISOString();
      const existingBoard = await getWeekBoard(clientUserId, weekStartISO, builderType);
      const saved: WeekBoard = {
        ...processedBoard,
        id: `week-${weekStartISO}`,
        meta: {
          ...existingBoard?.meta,
          ...processedBoard.meta,
          createdAt: existingBoard?.meta?.createdAt ?? now,
          lastUpdatedAt: now,
          providerUpdatedAt: now,
        },
      };

      await upsertWeekBoard(clientUserId, weekStartISO, saved, builderType);

      // Publish to default (patient-facing) namespace so the patient's
      // WeeklyMealBoard always reflects the latest provider plan.
      if (builderType) {
        await upsertWeekBoard(clientUserId, weekStartISO, saved, '');
      }

      logActivityFireAndForget(
        access.proUserId,
        clientUserId,
        "board_updated",
        "weekly_board",
        `week-${weekStartISO}`,
        { weekStartISO, builderType, imagesProcessed, imagesPending, updatedBy: "pro" }
      );

      pushToUser(clientUserId, {
        title: "Your coach updated your meal plan",
        body: "Your weekly meal board has been updated. Tap to review.",
        url: "/weekly",
      });

      return res.json({
        weekStartISO,
        week: normalizeBoard(saved),
        source: "db",
        imagesProcessed,
        imagesPending,
      });
    } catch (error) {
      console.error("Pro weekly-board PUT error:", error);
      return res.status(500).json({ error: "Failed to save weekly board" });
    }
  }
);

export default router;
