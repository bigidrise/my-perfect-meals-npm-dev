import { readShoppingQuantity } from "@shared/shoppingRecipeIngredient";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useState } from "react";
import { ShoppingCart, Lock } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { InformationModal } from "@/components/ui/universal-modal";
import { useToast } from "@/hooks/use-toast";
import { useShoppingListStore } from "@/stores/shoppingListStore";
import { useFreeLock } from "@/hooks/useFreeLock";
import { UpgradeLockModal } from "@/components/upgrade/UpgradeLockModal";

type Ingredient = {
  name: string;
  qty?: number | string;
  unit?: string;
};

type Props = {
  ingredients: Ingredient[];
  mealName?: string;
  className?: string;
};

export default function ShoppingListSummaryButton({ ingredients, mealName, className }: Props) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useConsumerCopy();
  const [open, setOpen] = useState(false);
  const addItems = useShoppingListStore((state) => state.addItems);
  const { isFree, showLockModal, lockMessage, guardAction, closeLockModal } = useFreeLock();

  function handleClick() {
    guardAction("Smart grocery lists unlock with Essential.", () => {
      setOpen(true);
    });
  }

  function onAddToList() {
    if (ingredients.length === 0) return;
    
    const amounts = ingredients.map(i => readShoppingQuantity(i.qty));
    if (amounts.some(amount => !amount)) {
      toast({ title: t("Recipe quantity needs review"), description: t("Review ingredient names and quantities before adding to Shopping."), variant: "destructive" });
      return;
    }
    const items = ingredients.map((i, n) => ({
      name: i.name,
      quantity: amounts[n]!,
      unit: i.unit || '',
      notes: mealName
    }));
    
    addItems(items);
    setOpen(false);
    toast({ 
      title: "Added to Shopping List", 
      description: `${ingredients.length} items from ${mealName || 'this meal'} added to your Smart Grocery List` 
    });
    setLocation("/shopping-list-v2");
  }

  if (ingredients.length === 0) return null;

  return (
    <>
      <Button
        onClick={handleClick}
        className={className || `${isFree ? "bg-green-500/10 text-green-200/50 border border-green-400/20" : "bg-green-500/20 hover:bg-green-500/30 text-green-200 border border-green-400/30"}`}
        data-testid="button-show-shopping-list"
      >
        <ShoppingCart className="h-4 w-4 mr-2" />
        Shopping
        {isFree && <Lock className="h-3 w-3 ml-1 opacity-60" />}
      </Button>

      <InformationModal
        open={open}
        onOpenChange={setOpen}
        title={
          <span className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5" />
            Shopping List
            {mealName && <span className="text-sm font-normal text-white/70">— {mealName}</span>}
          </span>
        }
        className="max-w-lg bg-white/5 backdrop-blur-2xl border-white/30 text-white"
        footer={
          <>
            <Button
              variant="outline"
              className="border-white/30 text-white/80"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={onAddToList}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              <ShoppingCart className="h-4 w-4 mr-2" />
              Add to Smart Grocery List
            </Button>
          </>
        }
      >
          <div className="space-y-3">
            <div className="rounded-xl p-4 bg-black/20 border border-white/15 max-h-[400px] overflow-auto">
              <div className="space-y-2">
                {ingredients.map((ing, idx) => (
                  <div key={idx} className="flex justify-between gap-4 text-sm">
                    <span className="flex-1">{ing.name}</span>
                    <span className="text-white/70 shrink-0">
                      {ing.qty} {ing.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <p className="text-xs text-white/60">
              {ingredients.length} ingredient{ingredients.length !== 1 ? 's' : ''} • Click "Add to Smart Grocery List" to save for shopping
            </p>
          </div>
      </InformationModal>

      <UpgradeLockModal open={showLockModal} onClose={closeLockModal} message={lockMessage} />
    </>
  );
}
