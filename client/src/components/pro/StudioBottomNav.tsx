import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Users, LayoutDashboard, ArrowLeftRight } from "lucide-react";
import { WorkspaceChooser } from "@/components/WorkspaceChooser";
import { useAuth } from "@/contexts/AuthContext";
import { useProUnreadCount } from "@/hooks/useProUnreadCount";
import type { WorkspaceAvailability } from "@shared/workspaceAvailability";
import {
  fetchWorkspaceAvailability,
} from "@/lib/workspaceAvailability";
import { deriveStudioNavigationAccess } from "@/lib/studioNavigationAccess";
import { IS_DEVELOPMENT } from "@/lib/developmentAuthRoutes";

export default function StudioBottomNav() {
  const [location, setLocation] = useLocation();
  const [showChooser, setShowChooser] = useState(false);
  const { user } = useAuth();
  const totalUnread = useProUnreadCount();
  const [availability, setAvailability] =
    useState<WorkspaceAvailability | null>(null);
  const [workspaceError, setWorkspaceError] = useState(false);

  useEffect(() => {
    let active = true;
    setAvailability(null);
    setWorkspaceError(false);
    fetchWorkspaceAvailability()
      .then((nextAvailability) => {
        if (active) setAvailability(nextAvailability);
      })
      .catch(() => {
        if (active) setWorkspaceError(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const studioNavigation = deriveStudioNavigationAccess(
    availability,
    user?.professionalRole,
    {
      development: IS_DEVELOPMENT,
      operatingStatus: user?.operatingStatus,
      physicianInterface: user?.developmentPhysicianStudioInterface,
    },
  );

  const isActive = (path: string) => location.startsWith(path);

  if (workspaceError) return (
    <div role="alert" className="fixed bottom-0 inset-x-0 z-40 border-t border-amber-500/30 bg-black p-4 text-sm text-amber-200"
      style={{ paddingBottom: "max(1rem, var(--safe-bottom, 0px))" }}>
      Workspace discovery failed. Your workspaces could not be verified.{" "}
      <button className="underline" onClick={() => window.location.reload()}>Retry</button>
    </div>
  );
  if (!studioNavigation.studioVisible) return null;

  return (
    <>
      {showChooser && (
        <WorkspaceChooser
          onSelected={() => setShowChooser(false)}
        />
      )}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 bg-black/80 backdrop-blur-xl border-t border-white/10"
        style={{ paddingBottom: "var(--safe-bottom, 0px)" }}
      >
        <div className="max-w-6xl mx-auto px-6">
          <div className="flex items-center justify-between h-16">
            {studioNavigation.careTeamVisible && (
              <button
                onClick={() => {
                  if (studioNavigation.careTeamDestination) {
                    setLocation(studioNavigation.careTeamDestination);
                  }
                }}
                className={`flex flex-col items-center text-xs ${
                  isActive("/care-team") ? "text-orange-500" : "text-white/60"
                }`}
              >
                <Users className="h-4 w-4 mb-1" />
                Care Team
              </button>
            )}

            {studioNavigation.proPortalVisible && (
              <button
                onClick={() => {
                  if (studioNavigation.proPortalDestination) {
                    setLocation(studioNavigation.proPortalDestination);
                  }
                }}
                className={`flex flex-col items-center text-xs ${
                  isActive("/pro") ? "text-orange-500" : "text-white/60"
                }`}
              >
                <div className="relative mb-1">
                  <LayoutDashboard className="h-4 w-4" />
                  {totalUnread > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500" />
                    </span>
                  )}
                </div>
                Pro Portal
              </button>
            )}

            <button
              onClick={() => setShowChooser(true)}
              className="flex flex-col items-center text-xs text-white/60"
            >
              <ArrowLeftRight className="h-4 w-4 mb-1" />
              Switch
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
