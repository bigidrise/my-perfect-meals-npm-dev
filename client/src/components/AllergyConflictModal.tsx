/**
 * AllergyConflictModal
 *
 * Shown when a meal request conflicts with the user's allergy profile.
 * Instead of a hard block, it offers a clear three-way choice:
 *
 *  "Make it safe for me"  — DAL path: Chef adapts the dish (no PIN needed)
 *  "Make the original"    — Safety PIN path: user overrides with PIN
 *  "Cancel"               — user backs out
 *
 * For identity-collapse conflicts (the allergen IS the dish), the "Make it safe"
 * option is replaced with a clearer "Find me something similar" message.
 */

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ChefHat, ShieldAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getSafetyAllergenDisplay } from "@/lib/safetyAllergenDisplay";

export interface AllergyConflictPayload {
  type: "conflict_adaptable" | "conflict_identity_collapse";
  allergens: string[];
  matchedTerms: string[];
  dishName: string;
}

interface AllergyConflictModalProps {
  conflict: AllergyConflictPayload | null;
  onMakeSafe: () => void;
  onMakeOriginal: () => void;
  onCancel: () => void;
}

function formatAllergenList(
  allergens: string[],
  language: string,
  fallback: string
): string {
  if (allergens.length === 0) return fallback;
  return new Intl.ListFormat(language, {
    style: "long",
    type: "conjunction",
  }).format(allergens);
}

export function AllergyConflictModal({
  conflict,
  onMakeSafe,
  onMakeOriginal,
  onCancel,
}: AllergyConflictModalProps) {
  const { t, i18n } = useTranslation();
  if (!conflict) return null;

  const isIdentityCollapse = conflict.type === "conflict_identity_collapse";
  const allergenLabel = formatAllergenList(
    conflict.allergens.map((allergen) => getSafetyAllergenDisplay(allergen, t)),
    i18n.resolvedLanguage || i18n.language || "en",
    t("allergyConflict.fallbackAllergen")
  );
  const dishLabel = conflict.dishName || t("allergyConflict.fallbackDish");

  return (
    <Dialog open={!!conflict} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="sm:max-w-md bg-gray-950 border border-gray-800 text-white">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <AlertTriangle className="h-5 w-5 text-amber-400" />
            <DialogTitle className="text-base text-white">{t("allergyConflict.title")}</DialogTitle>
          </div>
          <DialogDescription className="text-sm leading-relaxed text-gray-400">
            {t(
              isIdentityCollapse
                ? "allergyConflict.identityConflict"
                : "allergyConflict.adaptableConflict",
              { dish: dishLabel, allergens: allergenLabel }
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 pt-2">
          {!isIdentityCollapse && (
            <Button
              onClick={onMakeSafe}
              className="w-full justify-start gap-3 bg-green-600 hover:bg-green-700 text-white"
            >
              <ChefHat className="h-4 w-4 shrink-0" />
              <span className="text-left">
                <span className="font-semibold block">{t("allergyConflict.makeSafe")}</span>
                <span className="text-xs opacity-90 font-normal">
                  {t("allergyConflict.adaptDescription")}
                </span>
              </span>
            </Button>
          )}

          <Button
            onClick={onMakeOriginal}
            variant="outline"
            className="w-full justify-start gap-3 bg-transparent border-amber-500/60 text-white hover:bg-amber-900/30 hover:border-amber-400"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="text-left">
              <span className="font-semibold block">
                {t(isIdentityCollapse
                  ? "allergyConflict.makeOriginalWithPin"
                  : "allergyConflict.makeOriginal")}
              </span>
              <span className="text-xs text-gray-400 font-normal">
                {t("allergyConflict.overrideDescription")}
              </span>
            </span>
          </Button>

          <Button
            onClick={onCancel}
            variant="ghost"
            className="w-full gap-2 text-gray-500 hover:text-gray-300 hover:bg-gray-800"
          >
            <X className="h-4 w-4" />
            {t("safetyPin.cancel")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
