import { useState, useRef, useCallback } from "react";
import { apiUrl } from "@/lib/resolveApiBase";
import { handleDefinitiveAuthFailure, SESSION_EXPIRED_MESSAGE } from "@/lib/authRequired";
import { getAuthHeaders } from "@/lib/auth";
import type { DiversityContext } from "@/lib/diversityContext";
import { projectServerDiabeticMemory, type DiabeticMemoryContext } from "@/lib/diabeticMemory";

export type DietType = 
  | 'anti-inflammatory'
  | 'liver-support'
  | 'liver-disease'
  | 'kidney-disease'
  | 'heart-failure'
  | 'oncology-support'
  | 'diabetic'
  | 'glp1'
  | 'beachbody'
  | 'performance'
  | 'general-nutrition'
  | 'procare'
  | null;

export type BeachBodyPhase = 'lean' | 'carb-control' | 'maintenance' | 'sculpt';

export type BuilderMode = 'lifestyle' | 'targeted' | 'hybrid';

export interface StarchContext {
  strategy: 'one' | 'flex'; // legacy — kept for backward compat; ignored when starchMealsAllowed is set
  // ── Prescription fields (preferred) ──────────────────────────────────────
  starchMealsAllowed?: number;           // integer from prescription resolver
  starchyCarbsRemaining?: number;        // grams of starchy carbs remaining today
  gramsPerRemainingStarchMeal?: number;  // adaptive per-meal gram target
  distributionStrategy?: 'even' | 'workout' | 'morning' | 'evening' | 'ai';
  isZeroStarchDay?: boolean;             // rest day / clinical zero-starch protocol
  dateISO?: string;                      // YYYY-MM-DD the context applies to
  // ── Existing slots ────────────────────────────────────────────────────────
  existingMeals?: Array<{
    slot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    hasStarch: boolean;
  }>;
  forceStarch?: boolean;
  forceFiberBased?: boolean;
}

interface Meal {
  servings?: number;
  nutritionBasis?: "recipe-total" | "per-serving";
  id: string;
  name: string;
  title?: string;
  description?: string;
  ingredients: Array<{ name: string; quantity: string; unit: string }>;
  instructions?: string | string[];
  imageUrl?: string | null;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  mealType?: string;
  nutritionVerification?: string;
  nutritionPrecise?: unknown;
  nutritionKnown?: unknown;
  recipePreview?: boolean;
  nutrition?: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    starchyCarbs?: number;
    fibrousCarbs?: number;
  };
  medicalBadges?: string[];
  substitutionNotes?: string[];
  macroGoalNotice?: { message: string; basis: "planned_forecast"; dateISO?: string };
  requestedMacroNotice?: string;
  dietClassification?: string | null;
  diabeticMemory?: DiabeticMemoryContext;
}

interface SafetyOptions {
  safetyMode?: 'STRICT' | 'CUSTOM' | 'CUSTOM_AUTHENTICATED' | 'ALLERGEN_ADAPT';
  overrideToken?: string;
  advisoryOverrideToken?: string;
  /** Compatibility field retained while creator routes migrate. */
  governanceOverrideToken?: string;
  actionRequest?: string;
  authorizationAction?: string;
  /** Only for callers that show a recipe without nutrition. */
  acceptsRecipePreview?: boolean;
}

export interface ExplicitOverride {
  item: string;
  confirmed: boolean;
}

export interface RemainingMacros {
  protein?: number;
  carbs?: number;
  fat?: number;
  calories?: number;
}

export interface PerformanceSessionContext {
  sessionType: string;
  sessionLabel: string;
  reasoning: string;
  starchyCarbs_g?: number;
  fibrousCarbs_g?: number;
}

interface UseCreateWithChefRequestResult {
  generating: boolean;
  progress: number;
  error: string | null;
  failureMessage: () => string | null;
  generateMeal: (description: string, mealType: "breakfast" | "lunch" | "dinner" | "meal4" | "meal5" | "meal6" | "snack", dietType?: DietType, dietPhase?: BeachBodyPhase, starchContext?: StarchContext, safetyOptions?: SafetyOptions, strictMode?: boolean, explicitOverride?: ExplicitOverride, userDietOverride?: boolean, diversityContext?: DiversityContext, remainingMacros?: RemainingMacros, builderMode?: BuilderMode, performanceSessionContext?: PerformanceSessionContext, generationContext?: string, dietOverride?: string | null, servings?: number, mpmAuthorityToken?: string, mpmConceptId?: string, mpmGeneration?: boolean) => Promise<Meal | null>;
  cancel: () => void;
}

export function useCreateWithChefRequest(userId?: string, proClientId?: string, householdProfileId?: string): UseCreateWithChefRequestResult {
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The server's localized reason for the latest failure, readable right after the call.
  const failureRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const tickerRef = useRef<number | null>(null);

  const startProgressTicker = () => {
    setProgress(0);
    tickerRef.current = window.setInterval(() => {
      setProgress((prev) => Math.min(prev + Math.random() * 8, 90));
    }, 500);
  };

  const stopProgressTicker = () => {
    if (tickerRef.current) {
      clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
    setProgress(100);
  };

  const cancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (tickerRef.current) {
      clearInterval(tickerRef.current);
      tickerRef.current = null;
    }
    setProgress(100);
    setGenerating(false);
  }, []);

  const generateMeal = async (
    description: string,
    mealType: "breakfast" | "lunch" | "dinner" | "meal4" | "meal5" | "meal6" | "snack",
    dietType?: DietType,
    dietPhase?: BeachBodyPhase,
    starchContext?: StarchContext,
    safetyOptions?: SafetyOptions,
    strictMode?: boolean,
    explicitOverride?: ExplicitOverride,
    userDietOverride?: boolean,
    diversityContext?: DiversityContext,
    remainingMacros?: RemainingMacros,
    builderMode?: BuilderMode,
    performanceSessionContext?: PerformanceSessionContext,
    generationContext?: string,
    dietOverride?: string | null,
    servings?: number,
    mpmAuthorityToken?: string,
    mpmConceptId?: string,
    mpmGeneration?: boolean,
  ): Promise<Meal | null> => {
    setGenerating(true);
    setError(null);
    startProgressTicker();

    abortControllerRef.current = new AbortController();

    try {
      const response = await fetch(apiUrl("/api/meals/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          type: "create-with-chef",
          mealType,
          input: description,
          count: 1,
          dietType: dietType || null,
          dietPhase: dietPhase || null,
          remainingMacros: remainingMacros || null,
          builderMode: builderMode || null,
          starchContext: starchContext || null,
          diversityContext: diversityContext || null,
          safetyMode: safetyOptions?.safetyMode || "STRICT",
          overrideToken: safetyOptions?.overrideToken,
          advisoryOverrideToken: safetyOptions?.advisoryOverrideToken,
          governanceOverrideToken: safetyOptions?.governanceOverrideToken,
          actionRequest: safetyOptions?.actionRequest,
          authorizationAction: safetyOptions?.authorizationAction,
          acceptsRecipePreview: safetyOptions?.acceptsRecipePreview === true,
          strictMode: strictMode === true,
          explicitOverride: explicitOverride || null,
          userDietOverride: userDietOverride === true,
          performanceSessionContext: performanceSessionContext || null,
          generationContext: generationContext || null,
          dietOverride: dietOverride || null,
          servings: servings || 1,
          mpmAuthorityToken: mpmAuthorityToken || undefined,
          mpmConceptId: mpmConceptId || undefined,
          mpmGeneration: mpmGeneration === true,
          proClientId: proClientId || undefined,
          householdProfileId: householdProfileId || undefined,
        }),
        signal: abortControllerRef.current.signal,
      });

      const data = await response.json();
      
      failureRef.current = !data.success && data.failureReason ? data.error ?? null : null;
      if (!response.ok || !data.success) {
        if (handleDefinitiveAuthFailure(response, data)) {
          throw new Error(SESSION_EXPIRED_MESSAGE);
        }
        if (data.safetyBlocked && data.error) {
          throw new Error(data.error);
        }
        throw new Error(data.error || data.message || "Failed to generate meal");
      }

      if (!data.meals?.[0]) {
        throw new Error("No meal found in response");
      }

      const generatedMeal = data.meals[0];
      const mealId = generatedMeal.id || `chef-${Date.now()}`;

      // No numbers at all for a preview: a zero would read as a verified value.
      if (generatedMeal.recipePreview) {
        stopProgressTicker();
        setGenerating(false);
        return { ...generatedMeal, id: mealId, title: generatedMeal.name } as Meal;
      }

      const meal: Meal = {
        nutritionVerification: generatedMeal.nutritionVerification,
        nutritionPrecise: (generatedMeal as any).nutritionPrecise,
        nutritionKnown: (generatedMeal as any).nutritionKnown,
        ...(generatedMeal.servings != null ? { servings: generatedMeal.servings } : {}),
        ...(generatedMeal.nutritionBasis ? { nutritionBasis: generatedMeal.nutritionBasis } : {}),
        id: mealId,
        name: generatedMeal.name,
        title: generatedMeal.name,
        description: generatedMeal.description,
        ingredients: generatedMeal.ingredients || [],
        instructions: generatedMeal.instructions,
        imageUrl: generatedMeal.imageUrl || null,
        calories: generatedMeal.calories,
        protein: generatedMeal.protein,
        carbs: generatedMeal.carbs,
        fat: generatedMeal.fat,
        starchyCarbs: generatedMeal.starchyCarbs || 0,
        fibrousCarbs: generatedMeal.fibrousCarbs || 0,
        mealType: generatedMeal.mealType || undefined,
        nutrition: {
          calories: generatedMeal.calories || 0,
          protein: generatedMeal.protein || 0,
          carbs: generatedMeal.carbs || 0,
          fat: generatedMeal.fat || 0,
          starchyCarbs: generatedMeal.starchyCarbs || 0,
          fibrousCarbs: generatedMeal.fibrousCarbs || 0,
        },
        medicalBadges: generatedMeal.medicalBadges || [],
        substitutionNotes: generatedMeal.substitutionNotes || undefined,
        macroGoalNotice: data.macroGoalNotice || undefined,
        requestedMacroNotice: data.requestedMacroNotice || undefined,
        dietClassification: generatedMeal.dietClassification || null,
        ...projectServerDiabeticMemory(generatedMeal, dietType === "diabetic"),
      };

      stopProgressTicker();
      setGenerating(false);

      return meal;
    } catch (err: any) {
      if (err.name === "AbortError") {
        console.log("Create With Chef request cancelled");
        return null;
      }
      console.error("Create With Chef error:", err);
      setError(err.message || "Failed to generate meal");
      stopProgressTicker();
      setGenerating(false);
      return null;
    }
  };

  return {
    generating,
    progress,
    error,
    failureMessage: () => failureRef.current,
    generateMeal,
    cancel,
  };
}
