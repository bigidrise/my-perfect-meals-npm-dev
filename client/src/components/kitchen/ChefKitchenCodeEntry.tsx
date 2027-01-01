import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import {
  resolveChefKitchenCode,
  chefKitchenInvitationPath
} from "@shared/chefKitchenCode";

export default function ChefKitchenCodeEntry({
  summaryLabel,
}: { summaryLabel?: string } = {}) {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);

  return (
    <details
      data-testid="chef-kitchen-code-entry"
      className="rounded-xl border border-orange-500/30 bg-black/60 p-4 mb-4"
    >
      <summary className="cursor-pointer font-semibold text-white">
        {summaryLabel || t("chefKitchenSharing.haveCode")}
      </summary>

      <form
        className="mt-3 space-y-3"
        onSubmit={event => {
          event.preventDefault();
          const slug = resolveChefKitchenCode(code);

          if (!slug) {
            setInvalid(true);
            return;
          }

          setLocation(chefKitchenInvitationPath(slug));
        }}
      >
        <input
          value={code}
          maxLength={89}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label={t("chefKitchenSharing.productCode")}
          aria-invalid={invalid}
          onChange={event => {
            setCode(event.target.value);
            setInvalid(false);
          }}
          className="w-full rounded-lg bg-white/10 border border-white/20 p-3 text-white"
          placeholder={t("chefKitchenSharing.productCode")}
        />

        {invalid && (
          <p role="alert" className="text-sm text-orange-300">
            {t("chefKitchenSharing.invalidCode")}
          </p>
        )}

        <button
          type="submit"
          className="w-full rounded-lg bg-orange-600 p-3 text-white font-semibold"
        >
          {t("chefKitchenSharing.continue")}
        </button>
      </form>
    </details>
  );
}
