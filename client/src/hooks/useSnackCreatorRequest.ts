import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useState, useRef, useCallback } from "react";
import { INGREDIENT_MEASUREMENT_ERROR_COPY, isIngredientMeasurementError } from "@/lib/ingredientMeasurementError";
import { apiUrl } from "@/lib/resolveApiBase";
import { handleDefinitiveAuthFailure, SESSION_EXPIRED_MESSAGE } from "@/lib/authRequired";
import { getAuthHeaders } from "@/lib/auth";
import type { DietClassification } from "@/types/meal";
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

interface Snack {
  servings?: number;
  nutritionBasis?: "recipe-total" | "per-serving";
  id: string;
  name: string;
  title?: string;
  description?: string;
  ingredients: Array<{ name: string; quantity: string; unit: string }>;
  instructions?: string | string[];
  imageUrl?: string;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  starchyCarbs?: number;
  fibrousCarbs?: number;
  nutrition?: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    starchyCarbs?: number;
    fibrousCarbs?: number;
  };
  medicalBadges?: string[];
  dietClassification?: DietClassification | null;
  diabeticMemory?: DiabeticMemoryContext;
}

export interface ExplicitOverride {
  item: string;
  confirmed: boolean;
}

interface UseSnackCreatorRequestResult {
  generating: boolean;
  progress: number;
  error: string | null;
  failureMessage: () => string | null;
  generateSnack: (description: string, dietType?: DietType, dietPhase?: BeachBodyPhase, overrideToken?: string, forceStarch?: boolean, strictMode?: boolean, explicitOverride?: ExplicitOverride, userDietOverride?: boolean, dateISO?: string, generationContext?: string) => Promise<Snack | null>;
  cancel: () => void;
}

export function useSnackCreatorRequest(userId?: string, householdProfileId?: string): UseSnackCreatorRequestResult {
  const { t } = useConsumerCopy();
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
    stopProgressTicker();
    setGenerating(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generateSnack = async (
    description: string,
    dietType?: DietType,
    dietPhase?: BeachBodyPhase,
    overrideToken?: string,
    forceStarch?: boolean,
    strictMode?: boolean,
    explicitOverride?: ExplicitOverride,
    userDietOverride?: boolean,
    dateISO?: string,
    generationContext?: string,
  ): Promise<Snack | null> => {
    setGenerating(true);
    setError(null);
    startProgressTicker();

    abortControllerRef.current = new AbortController();

    try {
      const response = await fetch(apiUrl("/api/meals/generate"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          type: "snack-creator",
          mealType: "snack",
          input: description,
          userId,
          count: 1,
          dietType: dietType || null,
          dietPhase: dietPhase || null,
          overrideToken: overrideToken || null,
          safetyMode: overrideToken ? "CUSTOM_AUTHENTICATED" : "STRICT",
          forceStarch: forceStarch || false,
          strictMode: strictMode === true,
          explicitOverride: explicitOverride || null,
          userDietOverride: userDietOverride === true,
          starchContext: dateISO ? { dateISO } : undefined,
          generationContext: generationContext || null,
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
        // Check if this is a safety/allergy block with detailed message
        if (data.safetyBlocked && data.error) {
          throw new Error(data.error);
        }
        if (response.status === 422 && isIngredientMeasurementError(data)) {
          throw new Error(t(INGREDIENT_MEASUREMENT_ERROR_COPY));
        }
        throw new Error(data.error || data.message || "Failed to generate snack");
      }

      if (!data.meals?.[0]) {
        throw new Error("No snack found in response");
      }

      const generatedSnack = data.meals[0];

      const snack: Snack = {
        ...(generatedSnack.servings != null ? { servings: generatedSnack.servings } : {}),
        ...(generatedSnack.nutritionBasis ? { nutritionBasis: generatedSnack.nutritionBasis } : {}),
        id: generatedSnack.id || `snack-${Date.now()}`,
        name: generatedSnack.name,
        title: generatedSnack.name,
        description: generatedSnack.description,
        ingredients: generatedSnack.ingredients || [],
        instructions: generatedSnack.instructions,
        imageUrl: generatedSnack.imageUrl,
        calories: generatedSnack.calories,
        protein: generatedSnack.protein,
        carbs: generatedSnack.carbs,
        fat: generatedSnack.fat,
        starchyCarbs: generatedSnack.starchyCarbs || 0,
        fibrousCarbs: generatedSnack.fibrousCarbs || 0,
        nutrition: {
          calories: generatedSnack.calories || 0,
          protein: generatedSnack.protein || 0,
          carbs: generatedSnack.carbs || 0,
          fat: generatedSnack.fat || 0,
          starchyCarbs: generatedSnack.starchyCarbs || 0,
          fibrousCarbs: generatedSnack.fibrousCarbs || 0,
        },
        medicalBadges: generatedSnack.medicalBadges || [],
        dietClassification: generatedSnack.dietClassification || null,
        ...projectServerDiabeticMemory(generatedSnack, dietType === "diabetic"),
      };

      stopProgressTicker();
      setGenerating(false);
      return snack;
    } catch (err: any) {
      if (err.name === "AbortError") {
        console.log("Snack Creator request cancelled");
        return null;
      }
      console.error("Snack Creator error:", err);
      setError(err.message || "Failed to generate snack");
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
    generateSnack,
    cancel,
  };
}
