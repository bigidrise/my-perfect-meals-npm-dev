import type { GetawayLocalizedMessage } from "../../shared/getawayAvailability";
import { PREGNANCY_PAUSE_MESSAGE } from "../../shared/pregnancyAvailability";

// Presentation metadata only. Never changes an enforcement decision.
const wholeFoodReasons = [
  {
    key: "wholeFood.clearProductPattern",
    reason: "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    codes: ["UPF_PRODUCT_PATTERN"],
  },
  {
    key: "wholeFood.industrialAdditives",
    reason: "Multiple industrial additive markers suggest an ultra-processed formulation.",
    codes: ["UPF_ADDITIVE_PATTERN"],
  },
  {
    key: "wholeFood.undocumentedPurpose",
    reason: "A processed nutrition product was identified without a documented matching need.",
    codes: ["UPF_PRODUCT_PATTERN", "UPF_ADDITIVE_PATTERN"],
  },
  {
    key: "wholeFood.packagedProductPattern",
    reason: "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    codes: ["UPF_PRODUCT_PATTERN", "UPF_ADDITIVE_PATTERN"],
  },
];

const wholeFoodSuffix =
  " Preserve the dish identity and required nutrition purpose while using a stronger practical form.";

const thyroidReasons: Readonly<Record<string, GetawayLocalizedMessage>> = {
  "Hard block: Iodine supplement (kelp/seaweed supplement)": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.iodineSupplement"
    }
  },
  "Hard block: Alcohol": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.alcohol"
    }
  },
  "Hard block: Energy drink": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.energyDrink"
    }
  },
  "Hard block: Soda / energy drink": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.sodaEnergyDrink"
    }
  },
  "Hard block: Deep fried preparation": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.deepFried"
    }
  },
  "Hard block: Fast food": {
    "key": "thyroid.hardBlock",
    "params": {
      "labelKey": "thyroid.fastFood"
    }
  },
  "Pseudoscientific claim detected: 'thyroid detox' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.detoxClaim"
    }
  },
  "Pseudoscientific claim detected: 'thyroid cleanse' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.cleanseClaim"
    }
  },
  "Pseudoscientific claim detected: 'heal your thyroid' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.healClaim"
    }
  },
  "Pseudoscientific claim detected: 'reverse Hashimoto's' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.reverseHashimotoClaim"
    }
  },
  "Pseudoscientific claim detected: 'boost your thyroid' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.boostClaim"
    }
  },
  "Pseudoscientific claim detected: 'cure thyroid' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.cureClaim"
    }
  },
  "Pseudoscientific claim detected: 'thyroid healing protocol' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.healingProtocolClaim"
    }
  },
  "Pseudoscientific claim detected: 'fix your thyroid' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.fixClaim"
    }
  },
  "Pseudoscientific claim detected: 'naturally treat thyroid' claim": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.naturalTreatmentClaim"
    }
  },
  "Pseudoscientific claim detected: 'thyroid superfood' wellness trope": {
    "key": "thyroid.pseudoscience",
    "params": {
      "labelKey": "thyroid.superfoodClaim"
    }
  }
};

export function getUpstreamRejectionMessage(
  code: string,
  reason: string,
): GetawayLocalizedMessage | undefined {
  for (const entry of wholeFoodReasons) {
    if (entry.codes.includes(code) && reason === entry.reason) {
      return { key: entry.key };
    }

    if (
      code === "whole-food-standard" &&
      reason === entry.reason + wholeFoodSuffix
    ) {
      return {
        key: entry.key,
        params: { guidanceKey: "wholeFood.preserveDishIdentity" },
      };
    }
  }

  if (
    code === "alpha-gal" &&
    reason === "Ingredient details are required to verify this food against the active Alpha-gal allergy."
  ) {
    return { key: "getaway.alphaGalIngredientEvidence" };
  }

  if (code === "pregnancy") {
    if (reason === PREGNANCY_PAUSE_MESSAGE) {
      return { key: "getaway.pregnancyPause" };
    }

    if (reason === "Ingredient details are required to verify pregnancy food safety.") {
      return { key: "getaway.pregnancyIngredientEvidence" };
    }
  }

  if (
    code === "thyroid" &&
    Object.prototype.hasOwnProperty.call(thyroidReasons, reason)
  ) {
    return thyroidReasons[reason];
  }

  // Unknown explanations retain their original reason without metadata.
  return undefined;
}
