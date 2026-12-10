import { getUpstreamRejectionMessage } from "../services/getawayRejectionMessages";

const cases = [
  {
    "code": "UPF_PRODUCT_PATTERN",
    "reason": "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    "expected": {
      "key": "wholeFood.clearProductPattern"
    }
  },
  {
    "code": "whole-food-standard",
    "reason": "A clearly ultra-processed product pattern was identified and a stronger practical alternative should be used. Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
    "expected": {
      "key": "wholeFood.clearProductPattern",
      "params": {
        "guidanceKey": "wholeFood.preserveDishIdentity"
      }
    }
  },
  {
    "code": "UPF_ADDITIVE_PATTERN",
    "reason": "Multiple industrial additive markers suggest an ultra-processed formulation.",
    "expected": {
      "key": "wholeFood.industrialAdditives"
    }
  },
  {
    "code": "whole-food-standard",
    "reason": "Multiple industrial additive markers suggest an ultra-processed formulation. Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
    "expected": {
      "key": "wholeFood.industrialAdditives",
      "params": {
        "guidanceKey": "wholeFood.preserveDishIdentity"
      }
    }
  },
  {
    "code": "UPF_PRODUCT_PATTERN",
    "reason": "A processed nutrition product was identified without a documented matching need.",
    "expected": {
      "key": "wholeFood.undocumentedPurpose"
    }
  },
  {
    "code": "UPF_ADDITIVE_PATTERN",
    "reason": "A processed nutrition product was identified without a documented matching need.",
    "expected": {
      "key": "wholeFood.undocumentedPurpose"
    }
  },
  {
    "code": "whole-food-standard",
    "reason": "A processed nutrition product was identified without a documented matching need. Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
    "expected": {
      "key": "wholeFood.undocumentedPurpose",
      "params": {
        "guidanceKey": "wholeFood.preserveDishIdentity"
      }
    }
  },
  {
    "code": "UPF_PRODUCT_PATTERN",
    "reason": "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    "expected": {
      "key": "wholeFood.packagedProductPattern"
    }
  },
  {
    "code": "UPF_ADDITIVE_PATTERN",
    "reason": "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used.",
    "expected": {
      "key": "wholeFood.packagedProductPattern"
    }
  },
  {
    "code": "whole-food-standard",
    "reason": "A packaged or ultra-processed product pattern was identified and a stronger practical alternative should be used. Preserve the dish identity and required nutrition purpose while using a stronger practical form.",
    "expected": {
      "key": "wholeFood.packagedProductPattern",
      "params": {
        "guidanceKey": "wholeFood.preserveDishIdentity"
      }
    }
  },
  {
    "code": "alpha-gal",
    "reason": "Ingredient details are required to verify this food against the active Alpha-gal allergy.",
    "expected": {
      "key": "getaway.alphaGalIngredientEvidence"
    }
  },
  {
    "code": "pregnancy",
    "reason": "My Perfect Pregnancy — Coming Soon in Clinical. Existing Pregnancy settings are preserved. Daily calorie and macro targets are not pregnancy-adjusted. Breastfeeding/postpartum-specific automated guidance is paused; follow your healthcare provider's advice.",
    "expected": {
      "key": "getaway.pregnancyPause"
    }
  },
  {
    "code": "pregnancy",
    "reason": "Ingredient details are required to verify pregnancy food safety.",
    "expected": {
      "key": "getaway.pregnancyIngredientEvidence"
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Iodine supplement (kelp/seaweed supplement)",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.iodineSupplement"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Alcohol",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.alcohol"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Energy drink",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.energyDrink"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Soda / energy drink",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.sodaEnergyDrink"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Deep fried preparation",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.deepFried"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Hard block: Fast food",
    "expected": {
      "key": "thyroid.hardBlock",
      "params": {
        "labelKey": "thyroid.fastFood"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'thyroid detox' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.detoxClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'thyroid cleanse' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.cleanseClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'heal your thyroid' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.healClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'reverse Hashimoto's' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.reverseHashimotoClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'boost your thyroid' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.boostClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'cure thyroid' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.cureClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'thyroid healing protocol' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.healingProtocolClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'fix your thyroid' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.fixClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'naturally treat thyroid' claim",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.naturalTreatmentClaim"
      }
    }
  },
  {
    "code": "thyroid",
    "reason": "Pseudoscientific claim detected: 'thyroid superfood' wellness trope",
    "expected": {
      "key": "thyroid.pseudoscience",
      "params": {
        "labelKey": "thyroid.superfoodClaim"
      }
    }
  }
];

describe("Getaway upstream rejection localization metadata", () => {
  test.each(cases)("maps $code: $reason", ({ code, reason, expected }) => {
    expect(getUpstreamRejectionMessage(code, reason)).toEqual(expected);
  });

  test.each(cases)("rejects incorrect category: $reason", ({ reason }) => {
    expect(getUpstreamRejectionMessage("unknown-category", reason)).toBeUndefined();
  });

  test.each(cases)("rejects altered explanation: $reason", ({ code, reason }) => {
    expect(getUpstreamRejectionMessage(code, reason + " altered")).toBeUndefined();
  });

  test.each(["constructor", "__proto__", "toString", "", "Unknown explanation"])(
    "does not map unknown thyroid explanation: %s",
    reason => {
      expect(getUpstreamRejectionMessage("thyroid", reason)).toBeUndefined();
    }
  );
});
