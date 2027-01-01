import { useEffect, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { useTranslation } from "react-i18next";
import { ChefHat } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";
import { isClinicalOrAbove } from "@/lib/subscriptionCheck";
import {
  buildAuthUrl,
  savePostOnboardingReturnTo,
} from "@/lib/safeReturnTo";

type Kitchen = {
  slug: string;
  displayName: string;
  bio: string | null;
};

export default function ChefKitchenInvitation() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const [, params] = useRoute<{ slug: string }>("/join/kitchen/:slug");
  const { user, loading, refreshUser } = useAuth();

  const slug = params?.slug || "";
  const invitation = `/join/kitchen/${encodeURIComponent(slug)}`;

  const [kitchen, setKitchen] = useState<Kitchen | null>(null);
  const [loadingKitchen, setLoadingKitchen] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  const signedIn = Boolean(user && !user.id.startsWith("guest-"));

  useEffect(() => {
    const controller = new AbortController();

    setKitchen(null);
    setLoadingKitchen(true);
    setError("");

    fetch(apiUrl(`/api/creator/kitchen-invite/${encodeURIComponent(slug)}`), {
      signal: controller.signal,
    })
      .then(async response => {
        if (!response.ok) throw new Error("Kitchen unavailable");
        const data = await response.json();
        setKitchen(data.kitchen);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(t("chefInvitation.unavailable"));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingKitchen(false);
      });

    return () => controller.abort();
  }, [slug]);

  async function joinKitchen() {
    if (!kitchen || !signedIn || joining) return;

    if (!isClinicalOrAbove(user)) {
      savePostOnboardingReturnTo(invitation);
      setLocation("/pricing?plan=mpm_ultimate");
      return;
    }

    if (!user?.onboardingCompletedAt) {
      savePostOnboardingReturnTo(invitation);
      setLocation("/onboarding");
      return;
    }

    setJoining(true);
    setError("");

    try {
      const response = await fetch(
        apiUrl(`/api/creator/kitchen-invite/${encodeURIComponent(slug)}/join`),
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ confirm: true }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        if (data.code === "CLINICAL_REQUIRED") {
          savePostOnboardingReturnTo(invitation);
          setLocation("/pricing?plan=mpm_ultimate");
          return;
        }

        if (data.code === "NUTRITION_ONBOARDING_REQUIRED") {
          savePostOnboardingReturnTo(invitation);
          setLocation("/onboarding");
          return;
        }

        setError(
          data.code === "EXISTING_SYSTEM_ASSOCIATION"
            ? t("chefInvitation.existingAssociation")
            : t("chefInvitation.joinFailed")
        );
        return;
      }

      await refreshUser();
      setLocation(`/kitchen/${encodeURIComponent(kitchen.slug)}`);
    } catch {
      setError(t("chefInvitation.joinFailed"));
    } finally {
      setJoining(false);
    }
  }

  return (
    <main className="min-h-[100dvh] bg-black text-white pb-12">
      <div
        className="min-h-[280px] bg-cover bg-center flex items-end"
        style={{
          backgroundImage: "linear-gradient(to top, #000, rgba(0,0,0,.1)), url('/images/kitchen-marquee-hero.jpg')",
        }}
      >
        <div className="w-full max-w-lg mx-auto px-6 py-8">
          <ChefHat className="h-8 w-8 text-orange-400 mb-3" />
          <p className="text-orange-300 text-sm font-semibold">
            My Perfect Meals
          </p>
          <h1 className="text-3xl font-bold break-words">
            {kitchen
              ? t("chefInvitation.welcome", {
                  name: kitchen.displayName,
                })
              : t("chefInvitation.heading")}
          </h1>
        </div>
      </div>

      <div className="max-w-lg mx-auto px-6 space-y-5">
        {(loadingKitchen || loading) && (
          <p className="text-sm text-white/90">{t("common.loading")}</p>
        )}

        {error && (
          <p role="alert" className="text-sm text-orange-200">
            {error}
          </p>
        )}

        {kitchen && (
          <>
            {kitchen.bio && (
              <p className="text-white/90 whitespace-pre-wrap break-words">
                {kitchen.bio}
              </p>
            )}

            <p className="text-white/90">
              {t("chefInvitation.description")}
            </p>

            <ul className="text-sm text-white space-y-3">
              <li>✓ {t("chefInvitation.recipes")}</li>
              <li>✓ {t("chefInvitation.personalize")}</li>
              <li>✓ {t("chefInvitation.favorites")}</li>
              <li>✓ {t("chefInvitation.dashboard")}</li>
            </ul>

            {!loading && !signedIn && (
              <div className="space-y-3">
                <p className="text-sm text-white/90">
                  {t("chefInvitation.plan")}
                </p>

                <button
                  type="button"
                  onClick={() => setLocation(buildAuthUrl({
                    mode: "signup",
                    returnTo: invitation,
                  }))}
                  className="w-full rounded-xl bg-orange-600 p-4 font-semibold"
                >
                  {t("chefInvitation.createAccount")}
                </button>

                <button
                  type="button"
                  onClick={() => setLocation(buildAuthUrl({
                    mode: "login",
                    returnTo: invitation,
                  }))}
                  className="w-full rounded-xl border border-white/20 p-4 font-semibold"
                >
                  {t("chefInvitation.signIn")}
                </button>
              </div>
            )}

            {!loading && signedIn && (
              <button
                type="button"
                disabled={joining}
                onClick={joinKitchen}
                className="w-full rounded-xl bg-orange-600 p-4 font-semibold disabled:opacity-50"
              >
                {joining
                  ? t("common.loading")
                  : !isClinicalOrAbove(user)
                    ? t("chefInvitation.viewPlans")
                    : !user?.onboardingCompletedAt
                      ? t("chefInvitation.completeProfile")
                      : t("chefInvitation.join")}
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}
