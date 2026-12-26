import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { Building2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { getAuthHeaders } from "@/lib/auth";
import { resolveBusinessCardState } from "@/lib/businessCardState";

const ORGANIZATION_PATHS = ["/business-organizations", "/business-dashboard"];

// Kept across page changes. Only "no organization" is checked again, so the
// popup stops appearing as soon as an organization has been set up.
let lookup: { userId: string; missing: Promise<boolean> } | null = null;

function organizationMissing(userId: string): Promise<boolean> {
  if (lookup?.userId !== userId) {
    const missing = resolveBusinessCardState((path) =>
      fetch(path, { headers: getAuthHeaders(), credentials: "include" }),
    ).then((result) => {
      // Errors, pending setup and recovery still open the page itself.
      if (result.state !== "none") return false;
      lookup = null;
      return true;
    });
    lookup = { userId, missing };
  }
  return lookup.missing;
}

/** Stops the organization links leading to an empty page when there is no organization. */
export function useOrganizationRequired() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [location, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const checking = useRef(false);

  useEffect(() => {
    if (user?.id) void organizationMissing(user.id);
  }, [user?.id, location]);

  const guard = (path: string) => (event: MouseEvent) => {
    if (!user?.id || !ORGANIZATION_PATHS.includes(path)) return;
    // Leave open-in-new-tab clicks alone.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    if (checking.current) return;
    checking.current = true;
    void organizationMissing(user.id).then((missing) => {
      checking.current = false;
      if (missing) setOpen(true);
      else setLocation(path);
    });
  };

  const modal = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border-orange-500/30 bg-neutral-950 text-white"
        data-testid="organization-required-dialog"
      >
        <DialogHeader>
          <Building2 className="mb-2 h-8 w-8 text-orange-400" />
          <DialogTitle>{t("businessNavigation.organizationRequiredTitle")}</DialogTitle>
          <DialogDescription className="text-white/70">
            {t("businessNavigation.organizationRequiredBody")}
          </DialogDescription>
        </DialogHeader>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setLocation("/business/setup?createNew=1");
          }}
          className="mt-2 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white active:scale-[0.98]"
        >
          {t("businessNavigation.organizationRequiredAction")}
        </button>
      </DialogContent>
    </Dialog>
  );

  return { guard, modal };
}
