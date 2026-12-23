import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import type { ProductDietaryGuidance as Guidance } from "@shared/productDietaryGuidance";

interface Props {
  guidance?: readonly Guidance[];
  productKey?: string;
}

const messages = {
  vegan: {
    appears_compatible: "Catalog ingredients appear consistent with your vegan diet.",
    incompatible: "Catalog ingredients indicate a conflict with your vegan diet.",
    insufficient_information: "Ingredient information is insufficient to assess your vegan diet.",
  },
  vegetarian: {
    appears_compatible: "Catalog ingredients appear consistent with your vegetarian diet.",
    incompatible: "Catalog ingredients indicate a conflict with your vegetarian diet.",
    insufficient_information: "Ingredient information is insufficient to assess your vegetarian diet.",
  },
  pescatarian: {
    appears_compatible: "Catalog ingredients appear consistent with your pescatarian diet.",
    incompatible: "Catalog ingredients indicate a conflict with your pescatarian diet.",
    insufficient_information: "Ingredient information is insufficient to assess your pescatarian diet.",
  },
} as const;

export function ProductDietaryGuidance({ guidance, productKey }: Props) {
  const { t } = useConsumerCopy();

  if (!productKey || !guidance?.length) return null;

  const visible = guidance.filter(item =>
    item.productKey === productKey &&
    Object.prototype.hasOwnProperty.call(messages, item.dietaryIdentity) &&
    Object.prototype.hasOwnProperty.call(messages[item.dietaryIdentity], item.status) &&
    (item.status === "insufficient_information" || item.evidence?.length > 0)
  );

  if (!visible.length) return null;

  return (
    <div className="mt-2 space-y-1" data-testid="product-dietary-guidance">
      {visible.map(item => (
        <p key={item.dietaryIdentity}
          className={item.status === "incompatible"
            ? "text-xs text-red-300"
            : "text-xs text-white/80"}>
          {t(messages[item.dietaryIdentity][item.status])}
        </p>
      ))}
      <p className="text-[11px] text-white/55">
        {t("Check the current package label. Dietary guidance does not establish allergy or medical safety.")}
      </p>
    </div>
  );
}
