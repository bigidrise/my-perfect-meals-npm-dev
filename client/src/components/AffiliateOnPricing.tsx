import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HandCoins, ShieldCheck, ChevronRight, Lock } from "lucide-react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { localizePricingText } from "@/i18n/pricingDisplay";
import { useAuth } from "@/contexts/AuthContext";
import { getTierForLookupKey } from "@shared/planFeatures";

const BENEFITS = [
  "30% recurring commissions for 24 months",
  "Dedicated affiliate link and referral tracking",
  "Personal affiliate dashboard",
  "Monthly payouts",
  "Marketing resources and affiliate support",
  "Early access to new features and programs",
];

export default function AffiliateOnPricing() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const isEs = (i18n.resolvedLanguage || i18n.language || "").toLowerCase().startsWith("es");
  const pricingText = (value: string) => localizePricingText(value, isEs);

  const tier = getTierForLookupKey(user?.planLookupKey);
  const isPro = tier === "premium" || tier === "ultimate";
  const isInternal = user?.accessTier === "PAID_FULL" && !user?.planLookupKey;
  const hasAccess = isPro || isInternal;

  return (
    <Card className="bg-black/60 text-white backdrop-blur-md border border-white/10 shadow-xl">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base md:text-lg">
            <HandCoins className="w-5 h-5 text-orange-400" />
            {pricingText("Business Suite & Affiliate Program")}
          </CardTitle>
          {!hasAccess && (
            <span className="shrink-0 px-2.5 py-1 rounded-full bg-orange-600/20 border border-orange-500/30 text-orange-400 text-[10px] font-semibold tracking-wide uppercase whitespace-nowrap">
              {pricingText("Pro & Above")}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm md:text-base text-white/90">
        {!hasAccess && (
          <div className="flex items-start gap-2.5 rounded-xl bg-orange-600/10 border border-orange-500/20 px-4 py-3">
            <Lock className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/80 leading-relaxed">
              {isEs ? "La suite empresarial de My Perfect Meals, incluido el programa estándar de afiliados, está disponible con la" : "The My Perfect Meals Business Suite — including the standard Affiliate Program — is available with the"}{" "}
              <span className="font-semibold text-orange-300">{pricingText("Pro subscription and above.")}</span>
            </p>
          </div>
        )}

        <p className="text-white/90 leading-relaxed text-sm">
          {pricingText("Share My Perfect Meals with your audience and earn recurring commissions on paid subscriptions you refer to the platform.")}
        </p>

        <div className="rounded-xl bg-orange-600/10 border border-orange-500/20 px-4 py-3">
          <p className="text-lg font-bold text-white">{pricingText("30% Commission")}</p>
          <p className="text-sm text-white/90 mt-0.5">
            {pricingText("Earn 30% recurring commissions on subscription payments for up to 24 months.")}
          </p>
        </div>

        <ul className="space-y-2">
          {BENEFITS.map((benefit) => (
            <li key={pricingText(benefit)} className="flex items-start gap-2 text-white/90 text-sm">
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" />
              {pricingText(benefit)}
            </li>
          ))}
        </ul>

        <div className="rounded-xl bg-white/5 border border-white/10 px-4 py-3">
          <p className="text-xs font-semibold text-white/80 uppercase tracking-wide mb-1">
            {pricingText("Separate Partnership Opportunities")}
          </p>
          <p className="text-xs text-white/90 leading-relaxed">
            {pricingText("Founding Partner and White Label programs are separate partnership opportunities with their own eligibility requirements. Top-performing affiliates, healthcare professionals, and industry partners may qualify for customized arrangements.")}
          </p>
        </div>

        <div className="pt-1">
          {hasAccess ? (
            <Button
              onClick={() => setLocation("/business-center")}
              className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white"
              data-testid="button-affiliate-go"
            >
              {pricingText("Go to Business Suite")}
              <ChevronRight className="w-3 h-3" />
            </Button>
          ) : (
            <Button
              onClick={() => setLocation("/pricing#pro")}
              className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white"
              data-testid="button-affiliate-upgrade"
            >
              <ShieldCheck className="w-4 h-4" />
              {pricingText("Upgrade to Pro to Access")}
              <ChevronRight className="w-3 h-3" />
            </Button>
          )}
        </div>

        <p className="text-xs text-white/90">
          {pricingText("Program terms may evolve as My Perfect Meals continues to grow.")}
        </p>
      </CardContent>
    </Card>
  );
}
