/**
 * BusinessSuiteGate
 * ─────────────────
 * Ensures the user is authenticated before rendering any Business Center page.
 * Unauthenticated visitors are redirected to /auth with their intended
 * Business Center destination preserved via `returnTo`, with a clear fallback
 * sign-in prompt so a blank screen is never rendered.
 *
 * Browsing is open to all authenticated users (Free, Pro, or higher).
 * Individual operational actions inside Business Center pages enforce paid
 * Pro access at the action level.
 */
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { Lock, ChevronRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { buildAuthUrl } from "@/lib/safeReturnTo";

interface Props {
  children: React.ReactNode;
}

export function BusinessSuiteGate({ children }: Props) {
  const { user, loading } = useAuth();
  const [location, setLocation] = useLocation();
  const { t } = useTranslation();

  const fullTarget =
    typeof window !== "undefined"
      ? `${location}${window.location.search || ""}`
      : location;
  const loginUrl = buildAuthUrl({ mode: "login", returnTo: fullTarget });
  const signupUrl = buildAuthUrl({ mode: "signup", returnTo: fullTarget });

  useEffect(() => {
    if (!loading && !user) {
      setLocation(loginUrl);
    }
  }, [loading, user, loginUrl, setLocation]);

  if (loading) return null;

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black via-orange-950/25 to-black flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl bg-black/70 border border-orange-500/35 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-500/20 border border-orange-500/35 flex items-center justify-center mx-auto">
            <Lock className="h-5 w-5 text-orange-400" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-white">
              {t("businessSuiteGate.title")}
            </h1>
            <p className="text-sm text-gray-200 leading-relaxed">
              {t("businessSuiteGate.description")}
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => setLocation(loginUrl)}
              className="w-full py-3 px-4 rounded-xl bg-orange-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <span>{t("businessSuiteGate.signIn")}</span>
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setLocation(signupUrl)}
              className="w-full py-3 px-4 rounded-xl bg-white/15 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <span>{t("businessSuiteGate.createAccount")}</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
