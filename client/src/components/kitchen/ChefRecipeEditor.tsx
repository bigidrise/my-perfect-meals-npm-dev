import type { ChefRecipeDraft } from "@shared/chefAuthoredRecipe";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { post } from "@/lib/api";

type Row = { quantity: string; unit: string; name: string; notes: string };
type Saved = {
  perServing: { calories: number; protein: number; carbs: number; fat: number } | null;
  unmatched: string[];
};

const emptyRow = (): Row => ({ quantity: "", unit: "", name: "", notes: "" });
const field = "bg-black/60 border-white/20 text-white placeholder:text-gray-400";

/** Saves the chef's recipe as written. It never calls a recipe generator. */
export function ChefRecipeEditor({
  open, onOpenChange, onOpenFavorites, initialDraft, onAnother,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenFavorites: () => void;
  initialDraft: ChefRecipeDraft;
  onAnother: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initialDraft.title);
  const [servings, setServings] = useState(initialDraft.servings == null ? "" : String(initialDraft.servings));
  const [rows, setRows] = useState<Row[]>(initialDraft.ingredients.length ? initialDraft.ingredients : [emptyRow()]);
  const [steps, setSteps] = useState(initialDraft.instructions.join("\n"));
  const [equipmentText, setEquipmentText] = useState(
    (initialDraft.equipment ?? []).join("\n")
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);

  const setRow = (index: number, key: keyof Row, value: string) =>
    setRows(all => all.map((row, i) => i === index ? { ...row, [key]: value } : row));

  function startNew() {
    setTitle(""); setServings(""); setSteps(""); setError(""); setSaved(null);
    setRows([emptyRow(), emptyRow(), emptyRow()]);
    setEquipmentText("");
  }

  async function save() {
    if (busy) return;
    const ingredients = rows
      .filter(row => Object.values(row).some(value => value.trim()))
      .map(({ notes, ...row }) => notes.trim() ? { ...row, notes } : row);
    const instructions = steps.split("\n").map(step => step.trim()).filter(Boolean);
    const equipment = equipmentText.split("\n")
      .map(item => item.trim()).filter(Boolean);

    const count = Number(servings);
    if (!title.trim() || !Number.isInteger(count) || count < 1 || count > 100 ||
        !ingredients.length || ingredients.some(row => !row.name.trim()) || !instructions.length) {
      setError(t("chefRecipeEditor.incomplete"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      setSaved(await post<Saved>("/api/creator/recipes", {
        title, servings: count, ingredients, instructions,
        ...(equipment.length ? { equipment } : {}),
      }));
    } catch {
      setError(t("chefRecipeEditor.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => {
      // A saved recipe is cleared on close; unsaved typing is kept.
      if (!value && saved) startNew();
      onOpenChange(value);
    }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto bg-black text-white border-white/20">
        <DialogTitle>{t("chefRecipeEditor.title")}</DialogTitle>

        {saved ? (
          <div className="space-y-4">
            <p role="status" className="font-semibold text-emerald-300">{t("chefRecipeEditor.saved")}</p>
            {saved.perServing ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold">{t("chefRecipeEditor.estimate")}</p>
                <p className="text-sm text-gray-200">
                  {(["calories", "protein", "carbs", "fat"] as const).map(key =>
                    `${t(`chefCatalog.${key}`)}: ${Math.round(saved.perServing![key])}${key === "calories" ? "" : "g"}`
                  ).join(" · ")}
                </p>
              </div>
            ) : (
              <div className="space-y-2 text-sm text-orange-200">
                <p>{t("chefRecipeEditor.noNutrition")}</p>
                {saved.unmatched.length > 0 && <p className="break-words">{saved.unmatched.join(", ")}</p>}
              </div>
            )}
            <button type="button" onClick={onOpenFavorites}
              className="w-full rounded-lg bg-rose-700 px-3 py-3 text-sm font-semibold">
              {t("chefWorkspace.openFavorites")}
            </button>
            <button type="button" onClick={onAnother}
              className="w-full rounded-lg bg-white/10 px-3 py-3 text-sm font-semibold">
              {t("chefRecipeEditor.another")}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-gray-200">{t("chefRecipeEditor.reviewExtracted")}</p>

            <label className="block space-y-1 text-sm font-semibold">
              <span>{t("chefRecipeEditor.name")}</span>
              <Input className={field} value={title} maxLength={200}
                onChange={e => setTitle(e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm font-semibold">
              <span>{t("chefRecipeEditor.servings")}</span>
              <Input className={field} value={servings} type="number" inputMode="numeric"
                min={1} max={100} step={1} onChange={e => setServings(e.target.value)} />
            </label>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">{t("chefRecipeEditor.ingredients")}</legend>
              {rows.map((row, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-white/15 p-2">
                  {(["quantity", "unit", "name", "notes"] as const).map(key => (
                    <Input key={key} className={`${field} ${key === "name" ? "col-span-2 order-first" : ""}`}
                      value={row[key]} maxLength={key === "name" || key === "notes" ? 200 : 40}
                      placeholder={t(`chefRecipeEditor.${key === "name" ? "ingredient" : key}`)}
                      aria-label={`${t(`chefRecipeEditor.${key === "name" ? "ingredient" : key}`)} ${i + 1}`}
                      onChange={e => setRow(i, key, e.target.value)} />
                  ))}
                  {rows.length > 1 && (
                    <button type="button" className="col-span-2 justify-self-end text-xs text-rose-300"
                      onClick={() => setRows(all => all.filter((_, index) => index !== i))}>
                      {t("chefRecipeEditor.remove")}
                    </button>
                  )}
                </div>
              ))}
              <button type="button" onClick={() => setRows(all => [...all, emptyRow()])}
                className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold">
                {t("chefRecipeEditor.add")}
              </button>
            </fieldset>

            <label className="block space-y-1 text-sm font-semibold">
              <span>{t("chefRecipeEditor.equipment")}</span>
              <Textarea className={field} value={equipmentText}
                placeholder={t("chefRecipeEditor.equipmentHint")}
                onChange={e => setEquipmentText(e.target.value)} />
            </label>

            <label className="block space-y-1 text-sm font-semibold">
              <span>{t("chefRecipeEditor.instructions")}</span>
              <Textarea className={`${field} min-h-[140px]`} value={steps}
                placeholder={t("chefRecipeEditor.instructionsHint")}
                onChange={e => setSteps(e.target.value)} />
            </label>

            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button type="button" disabled={busy} onClick={save}
              className="w-full rounded-lg bg-orange-600 px-3 py-3 text-sm font-semibold disabled:opacity-50">
              {t(busy ? "chefRecipeEditor.saving" : "chefRecipeEditor.save")}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
