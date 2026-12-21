import { UniversalDialog } from "@/components/ui/universal-modal";
import { useTranslation } from "react-i18next";

interface OrganizationPaidSuccessPromptProps {
  open: boolean;
  hasLinkedRewardful: boolean;
  onContinue: () => void;
  onDismiss: () => void;
}

export default function OrganizationPaidSuccessPrompt({
  open,
  hasLinkedRewardful,
  onContinue,
  onDismiss,
}: OrganizationPaidSuccessPromptProps) {
  const { t } = useTranslation();
  const description = hasLinkedRewardful
    ? t("organizationPaidSuccess.linkedDescription")
    : t("organizationPaidSuccess.setupDescription");

  return (
    <UniversalDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss();
      }}
      title={t("organizationPaidSuccess.title")}
      description={description}
      disableBodyScroll
      className="bg-black text-white border border-orange-500/35 [&_h2]:text-white [&_p]:text-gray-200"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-xl bg-zinc-800 border border-white/20 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            {t("organizationPaidSuccess.later")}
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            {hasLinkedRewardful ? t("organizationPaidSuccess.manage") : t("organizationPaidSuccess.setup")}
          </button>
        </div>
      }
    >
      {null}
    </UniversalDialog>
  );
}
