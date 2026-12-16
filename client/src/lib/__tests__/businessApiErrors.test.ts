import { createInstance } from "i18next";
import { localizeBusinessApiError } from "../businessApiErrors";
import en from "../../i18n/locales/en.json";
import es from "../../i18n/locales/es.json";

describe("Business API error localization", () => {
  const instance = createInstance();

  beforeAll(async () => {
    await instance.init({
      lng: "en",
      fallbackLng: false,
      resources: {
        en: { translation: en },
        es: { translation: es },
      },
      interpolation: { escapeValue: false },
    });
  });

  function flatten(
    value: Record<string, unknown>,
    prefix = ""
  ): Record<string, string> {
    const result: Record<string, string> = {};

    for (const [key, entry] of Object.entries(value)) {
      const full = prefix ? `${prefix}.${key}` : key;

      if (typeof entry === "string") {
        result[full] = entry;
      } else if (entry && typeof entry === "object") {
        Object.assign(
          result,
          flatten(entry as Record<string, unknown>, full)
        );
      }
    }

    return result;
  }

  test("English and Spanish catalogs have matching keys", () => {
    const english = flatten(en.businessApiErrors);
    const spanish = flatten(es.businessApiErrors);

    expect(Object.keys(english).sort())
      .toEqual(Object.keys(spanish).sort());

    for (const key of Object.keys(english)) {
      expect(english[key].trim()).not.toBe("");
      expect(spanish[key].trim()).not.toBe("");
      expect(spanish[key]).not.toBe(english[key]);
    }
  });

  test.each(["en", "es"])(
    "resolves every registered error code in %s",
    (language) => {
      const t = instance.getFixedT(language);
      const catalog = language === "es" ? es : en;

      for (const [code, expected] of Object.entries(
        catalog.businessApiErrors.codes
      )) {
        expect(
          localizeBusinessApiError({ code }, t)
        ).toBe(expected);
      }
    }
  );

  test.each(["en", "es"])(
    "structured codes take priority over legacy messages in %s",
    (language) => {
      const t = instance.getFixedT(language);

      expect(localizeBusinessApiError({
        code: "SEATS_FULL",
        error: "Valid email required.",
      }, t)).toBe(
        t("businessApiErrors.codes.SEATS_FULL")
      );
    }
  );

  test.each(["en", "es"])(
    "operation-specific email failures remain distinct in %s",
    (language) => {
      const t = instance.getFixedT(language);
      const error = {
        code: "INVITATION_EMAIL_DELIVERY_FAILED",
      };

      const sent = localizeBusinessApiError(
        error, t, "teamInvite"
      );

      const resent = localizeBusinessApiError(
        error, t, "resendInvite"
      );

      expect(sent).toBe(t(
        "businessApiErrors.operations.teamInvite.INVITATION_EMAIL_DELIVERY_FAILED"
      ));

      expect(resent).toBe(t(
        "businessApiErrors.operations.resendInvite.INVITATION_EMAIL_DELIVERY_FAILED"
      ));

      expect(sent).not.toBe(resent);
    }
  );

  test("recognized legacy errors are translated", () => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError({
      error: "Valid email required.",
    }, t)).toBe(
      es.businessApiErrors.codes.INVALID_EMAIL
    );
  });

  test("unknown errors do not expose sensitive diagnostics", () => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError({
      code: "UNKNOWN_INTERNAL_ERROR",
      error: "Synthetic private diagnostic",
    }, t, "billing")).toBe(
      es.businessApiErrors.fallbacks.billing
    );
  });

  test("unknown structured codes do not become legacy errors", () => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError({
      code: "UNKNOWN_ERROR",
      error: "Valid email required.",
    }, t, "teamInvite")).toBe(
      es.businessApiErrors.fallbacks.teamInvite
    );
  });

  test.each([
    null,
    undefined,
    123,
    {},
    [],
    new Error("Synthetic internal diagnostic"),
    { code: "__proto__" },
    { error: "constructor" },
    { error: "__proto__" },
  ])("malformed errors safely fall back: %p", (error) => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError(
      error, t, "workspace"
    )).toBe(
      es.businessApiErrors.fallbacks.workspace
    );
  });


  test.each(["en", "es"])(
    "translates clinic administrator authorization errors in %s",
    (language) => {
      const t = instance.getFixedT(language);
      const expected = t(
        "businessApiErrors.codes.BUSINESS_ADMIN_REQUIRED"
      );

      expect(localizeBusinessApiError({
        code: "BUSINESS_ADMIN_REQUIRED",
      }, t, "clinicLink")).toBe(expected);

      expect(localizeBusinessApiError({
        error: "Business administrator access required.",
      }, t, "clinicLink")).toBe(expected);
    }
  );

  test.each(["en", "es"])(
    "preserves clinic enrollment error specificity in %s",
    (language) => {
      const t = instance.getFixedT(language);

      const codes = [
        "INVALID_CAPACITY",
        "PILOT_ENROLLMENT_CLOSED",
        "LINK_NOT_FOUND",
        "LINK_REVOKED",
        "LINK_EXPIRED",
        "LINK_CAPACITY",
        "PILOT_CLIENT_CAPACITY",
        "USER_NOT_FOUND",
        "CLINIC_TOKEN_REQUIRED",
        "CLINIC_LINK_INSPECT_FAILED",
        "CLINIC_LINK_CREATE_FAILED",
        "CLINIC_ENROLLMENT_FAILED",
      ];

      for (const code of codes) {
        expect(localizeBusinessApiError({
          code,
          error: "Synthetic internal diagnostic",
        }, t, "clinicLink")).toBe(
          t(`businessApiErrors.codes.${code}`)
        );
      }
    }
  );

  test.each(["en", "es"])(
    "uses safe clinic-specific fallbacks in %s",
    (language) => {
      const t = instance.getFixedT(language);
      const expected = t(
        "businessApiErrors.fallbacks.clinicLink"
      );

      const errors = [
        null,
        undefined,
        {},
        new Error("Synthetic internal diagnostic"),
        {
          code: "UNKNOWN_CLINIC_ERROR",
          error: "Synthetic private diagnostic",
        },
        {
          code: "UNKNOWN_CLINIC_ERROR",
          error: "Business administrator access required.",
        },
        {
          error: "Synthetic database diagnostic",
        },
      ];

      for (const error of errors) {
        const result = localizeBusinessApiError(
          error, t, "clinicLink"
        );

        expect(result).toBe(expected);
        expect(result).not.toContain("Synthetic");
        expect(result).not.toContain("UNKNOWN_CLINIC_ERROR");
      }
    }
  );

  test("activation reconciliation retains its warning", () => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError({
      code: "ACTIVATION_RECONCILIATION_REQUIRED",
    }, t, "rewardful")).toBe(
      es.businessApiErrors.codes.ACTIVATION_RECONCILIATION_REQUIRED
    );
  });

  test("invitation acceptance preserves account instructions", () => {
    const t = instance.getFixedT("es");

    expect(localizeBusinessApiError({
      code: "EMAIL_MISMATCH",
    }, t, "invitationAccept")).toBe(
      es.businessApiErrors.operations.invitationAccept.EMAIL_MISMATCH
    );
  });

  describe("Workspace error isolation", () => {
    const contexts = [
      "studioRenewal",
      "studioCheckout",
      "studioAttachment",
      "organizationRenewal",
      "organizationCheckout",
      "organizationAttachment",
    ] as const;

    describe.each(["en", "es"])("%s workspace errors", (language) => {
      const tr = (key: string) =>
        instance.getFixedT(language)(key);

      test("generic Stripe error respects checkout context", () => {
        const t = instance.getFixedT(language);
        const error = {
          error: "Stripe billing is not configured.",
        };

        expect(localizeBusinessApiError(
          error, t, "studioCheckout"
        )).toBe(tr(
          "businessApiErrors.codes.STUDIO_CHECKOUT_UNAVAILABLE"
        ));

        expect(localizeBusinessApiError(
          error, t, "organizationCheckout"
        )).toBe(tr(
          "businessApiErrors.codes.ORGANIZATION_CHECKOUT_UNAVAILABLE"
        ));
      });

      test("generic Stripe error is not globally mapped", () => {
        expect(localizeBusinessApiError(
          { error: "Stripe billing is not configured." },
          instance.getFixedT(language),
          "general"
        )).toBe(tr("businessApiErrors.fallbacks.general"));
      });

      test.each(contexts)(
        "generic structured server error uses %s fallback",
        (context) => {
          expect(localizeBusinessApiError(
            { code: "SERVER_ERROR" },
            instance.getFixedT(language),
            context
          )).toBe(tr(
            `businessApiErrors.fallbacks.${context}`
          ));
        }
      );

      test.each(contexts)(
        "generic legacy server error uses %s fallback",
        (context) => {
          expect(localizeBusinessApiError(
            { error: "Server error." },
            instance.getFixedT(language),
            context
          )).toBe(tr(
            `businessApiErrors.fallbacks.${context}`
          ));
        }
      );

      test.each(contexts)(
        "unknown structured errors use %s fallback",
        (context) => {
          expect(localizeBusinessApiError(
            {
              code: "UNKNOWN_WORKSPACE_ERROR",
              error: "Stripe billing is not configured.",
            },
            instance.getFixedT(language),
            context
          )).toBe(tr(
            `businessApiErrors.fallbacks.${context}`
          ));
        }
      );

      test.each(contexts)(
        "opposite workspace structured codes rejected in %s",
        (context) => {
          const code = context.startsWith("studio")
            ? "ORGANIZATION_BILLING_NEEDS_REVIEW"
            : "STUDIO_BILLING_NEEDS_REVIEW";

          expect(localizeBusinessApiError(
            { code },
            instance.getFixedT(language),
            context
          )).toBe(tr(
            `businessApiErrors.fallbacks.${context}`
          ));
        }
      );

      test("Studio legacy renewal error stays in Studio renewal", () => {
        const t = instance.getFixedT(language);
        const error = {
          error: "Studio billing changes are not available.",
        };

        expect(localizeBusinessApiError(
          error, t, "studioRenewal"
        )).toBe(tr(
          "businessApiErrors.codes.STUDIO_BILLING_UNAVAILABLE"
        ));

        expect(localizeBusinessApiError(
          error, t, "organizationRenewal"
        )).toBe(tr(
          "businessApiErrors.fallbacks.organizationRenewal"
        ));
      });

      test("Organization legacy renewal error stays in Organization renewal", () => {
        const t = instance.getFixedT(language);
        const error = {
          error: "Organization billing changes are not available.",
        };

        expect(localizeBusinessApiError(
          error, t, "organizationRenewal"
        )).toBe(tr(
          "businessApiErrors.codes.ORGANIZATION_BILLING_UNAVAILABLE"
        ));

        expect(localizeBusinessApiError(
          error, t, "studioRenewal"
        )).toBe(tr(
          "businessApiErrors.fallbacks.studioRenewal"
        ));
      });

      test("Studio attachment errors remain operation specific", () => {
        const t = instance.getFixedT(language);
        const error = {
          error: "No Studio is attached to this account.",
        };

        expect(localizeBusinessApiError(
          error, t, "studioAttachment"
        )).toBe(tr(
          "businessApiErrors.codes.STUDIO_NOT_ATTACHED"
        ));

        expect(localizeBusinessApiError(
          error, t, "studioCheckout"
        )).toBe(tr(
          "businessApiErrors.fallbacks.studioCheckout"
        ));
      });

      test("Organization attachment errors remain operation specific", () => {
        const t = instance.getFixedT(language);
        const error = {
          error: "Organization ownership needs review. No access was changed.",
        };

        expect(localizeBusinessApiError(
          error, t, "organizationAttachment"
        )).toBe(tr(
          "businessApiErrors.codes.ORGANIZATION_OWNERSHIP_REVIEW"
        ));

        expect(localizeBusinessApiError(
          error, t, "organizationCheckout"
        )).toBe(tr(
          "businessApiErrors.fallbacks.organizationCheckout"
        ));
      });

      test("Studio payment verification warnings are preserved", () => {
        const t = instance.getFixedT(language);

        for (const code of [
          "STUDIO_BILLING_VERIFICATION_PENDING",
          "STUDIO_CHECKOUT_UNBOUND",
          "STUDIO_ALREADY_PAID",
          "STUDIO_BILLING_IDENTITY_REVIEW",
        ]) {
          expect(localizeBusinessApiError(
            { code }, t, "studioCheckout"
          )).toBe(tr(`businessApiErrors.codes.${code}`));
        }
      });

      test("Organization payment verification warnings are preserved", () => {
        const t = instance.getFixedT(language);

        for (const code of [
          "BILLING_VERIFICATION_PENDING",
          "ORGANIZATION_CHECKOUT_UNBOUND",
          "ORGANIZATION_CHECKOUT_CONFLICT",
        ]) {
          expect(localizeBusinessApiError(
            { code }, t, "organizationCheckout"
          )).toBe(tr(`businessApiErrors.codes.${code}`));
        }
      });

      test.each(contexts)(
        "authentication errors remain available in %s",
        (context) => {
          expect(localizeBusinessApiError(
            { error: "Authentication required." },
            instance.getFixedT(language),
            context
          )).toBe(tr("businessApiErrors.codes.AUTH_REQUIRED"));
        }
      );

      test.each(contexts)(
        "private diagnostics are suppressed in %s",
        (context) => {
          const result = localizeBusinessApiError(
            { error: "Synthetic private billing diagnostic" },
            instance.getFixedT(language),
            context
          );

          expect(result).toBe(tr(
            `businessApiErrors.fallbacks.${context}`
          ));

          expect(result).not.toContain("Synthetic");
        }
      );

      test("existing general server error behavior remains unchanged", () => {
        expect(localizeBusinessApiError(
          { code: "SERVER_ERROR" },
          instance.getFixedT(language),
          "general"
        )).toBe(tr("businessApiErrors.codes.SERVER_ERROR"));
      });
    });
  });
});
