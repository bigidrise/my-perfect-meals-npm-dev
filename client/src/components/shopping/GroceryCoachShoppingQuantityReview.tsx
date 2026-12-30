import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PillButton } from "@/components/ui/pill-button";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import type { ShoppingQuantityAnswer, ShoppingQuantityIssue } from "@/lib/groceryCoachShoppingQuantities";

export default function GroceryCoachShoppingQuantityReview({ issues, onCancel, onConfirm, allowBlank = false }: {
  issues: ShoppingQuantityIssue[];
  allowBlank?: boolean;
  onCancel: () => void;
  onConfirm: (answers: ShoppingQuantityAnswer[]) => void;
}) {
  const { t } = useConsumerCopy();
  const [answers, setAnswers] = useState(issues.map(issue => ({ quantity: "", unit: issue.unit })));
  const valid = answers.every(answer => (allowBlank && !answer.quantity.trim()) ||
    (answer.quantity.trim() && Number.isFinite(Number(answer.quantity))
    && Number(answer.quantity) > 0 && Number(answer.quantity) <= 1e8
    && answer.unit.trim() && answer.unit.trim().length <= 40));
  function update(index: number, field: keyof ShoppingQuantityAnswer, value: string) {
    setAnswers(current => current.map((answer, i) => i === index ? { ...answer, [field]: value } : answer));
  }
  return <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
    <DialogContent className="w-[calc(100%_-_2rem)] max-w-lg max-h-[80dvh] overflow-y-auto overscroll-contain bg-zinc-950 text-white border-white/20">
      <DialogHeader>
        <DialogTitle>{t("Review ingredient amounts for Shopping")}</DialogTitle>
        <DialogDescription className="text-gray-200">
          {t(allowBlank
            ? "Enter the amounts you know. Anything left blank is added to your list for you to review. Nothing is added until you confirm."
            : "This saved recipe has an unclear ingredient amount. Confirm only the amounts below for the full recipe. Nothing is added until you confirm.")}
        </DialogDescription>
      </DialogHeader>
      <form className="min-w-0 space-y-4" onSubmit={event => { event.preventDefault(); if (valid) onConfirm(answers); }}>
        {issues.map((issue, index) => <fieldset key={issue.index} className="min-w-0 space-y-2 rounded-xl border border-white/20 p-3">
          <legend className="px-1 text-sm font-semibold break-words">{issue.name}</legend>
          <p className="text-sm text-gray-200 break-words">
            {t("Saved amount: {{amount}}", { amount: issue.original || t("Not specified") })}
          </p>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm text-gray-200">{t("Amount")}
              <input className="mt-1 min-h-[44px] w-full min-w-0 rounded-lg border border-white/30 bg-black p-2 text-white"
                aria-label={t("Amount for {{ingredient}}", { ingredient: issue.name })} inputMode="decimal" required={!allowBlank}
                value={answers[index].quantity} onChange={event => update(index, "quantity", event.target.value)} />
            </label>
            <label className="min-w-0 text-sm text-gray-200">{t("Unit")}
              <input className="mt-1 min-h-[44px] w-full min-w-0 rounded-lg border border-white/30 bg-black p-2 text-white"
                aria-label={t("Unit for {{ingredient}}", { ingredient: issue.name })} maxLength={40} required={!allowBlank}
                value={answers[index].unit} onChange={event => update(index, "unit", event.target.value)} />
            </label>
          </div>
        </fieldset>)}
        <p className="text-sm text-gray-200">{t("These amounts apply only to Shopping. Your saved recipe, servings and nutrition stay unchanged.")}</p>
        <div className="flex flex-wrap gap-3">
          <PillButton type="button" className="!min-h-[44px] text-xs" onClick={onCancel}>{t("Cancel")}</PillButton>
          <PillButton type="submit" className="!min-h-[44px] text-xs bg-orange-600 text-white disabled:opacity-50" disabled={!valid}>
            {t("Confirm and add to Shopping")}
          </PillButton>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
