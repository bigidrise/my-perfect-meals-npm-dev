import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import type { WorkspaceAvailability } from "@shared/workspaceAvailability";
import { useAuth } from "@/contexts/AuthContext";
import { fetchWorkspaceAvailability } from "@/lib/workspaceAvailability";
import { deriveStudioNavigationAccess } from "@/lib/studioNavigationAccess";

// Same availability check and destination as the sidebar's Studio entry, so
// Trainer and Physician Studios open the same way.
export default function OpenMyStudioButton() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const { t } = useTranslation();
  const [availability, setAvailability] = useState<WorkspaceAvailability | null>(null);

  useEffect(() => {
    let active = true;
    setAvailability(null);
    fetchWorkspaceAvailability()
      .then((next) => { if (active) setAvailability(next); })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.id]);

  const { studioVisible, studioDestination } = deriveStudioNavigationAccess(
    availability,
    user?.professionalRole,
  );
  if (!studioVisible || !studioDestination) return null;

  return (
    <button
      type="button"
      onClick={() => setLocation(studioDestination)}
      className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-bold text-white active:scale-[0.98] transition-transform"
    >
      {t("partnerOnboarding.openMyStudio")}
    </button>
  );
}
