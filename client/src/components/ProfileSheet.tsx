import { WalkthroughSettings } from "@/components/walkthrough/WalkthroughControls";
import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import { useOrgBranding } from "@/hooks/useOrgBranding";
import { useOrgFlag } from "@/contexts/OrgContext";
import { useLocation } from "wouter";
import { apiUrl } from "@/lib/resolveApiBase";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  User,
  Shield,
  RefreshCcw,
  CreditCard,
  LogOut,
  ChevronRight,
  MessageCircle,
  Video,
  FileText,
  Trash2,
  Utensils,
  Camera,
  Loader2,
  ImageIcon,
  Users,
  LifeBuoy,
  Sparkles,
  Globe,
  GraduationCap,
} from "lucide-react";
import { logout, getAuthHeaders } from "@/lib/auth";
import { useAuth } from "@/contexts/AuthContext";
import { useFontSize } from "@/contexts/FontSizeContext";
import { useNarrationSpeed, type NarrationSpeed } from "@/contexts/NarrationSpeedContext";
import { LegacyNarration } from "@/components/LegacyNarration";
import { useToast } from "@/hooks/use-toast";
import MealReminders from "@/components/MealReminders";
import { MealReminderPanelFrame } from "@/components/MealReminderPanelFrame";
import { useReleaseNotice } from "@/hooks/useReleaseNotice";
import { UpdateBanner } from "@/components/UpdateBanner";
import { canAccessMealBuilders } from "@/lib/subscriptionCheck";
import { useUpgradeModal } from "@/contexts/UpgradeModalContext";
import { Capacitor } from "@capacitor/core";
import {
  Camera as CapacitorCamera,
  CameraResultType,
  CameraSource,
} from "@capacitor/camera";

interface ProfileSheetProps {
  children: React.ReactNode;
}

export function ProfileSheet({ children }: ProfileSheetProps) {
  const [, setLocation] = useLocation();
  const { t } = useTranslation();
  const { t: releaseCopy } = useConsumerCopy();
  const { user, setUser, refreshUser } = useAuth();
  const { requestUpgrade } = useUpgradeModal();
  const { fontSize, setFontSize } = useFontSize();
  const { narrationSpeed, setNarrationSpeed } = useNarrationSpeed();
  const { supportEmail, appName } = useOrgBranding();
  const { toast } = useToast();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showPhotoOptions, setShowPhotoOptions] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { pending, needsRefresh: hasUpdate, releaseId, releaseNotes } =
    useReleaseNotice(user?.id);

  const userName = user?.name || user?.username || "User";
  const userEmail = user?.email || "";
  const profilePhotoUrl = user?.profilePhotoUrl;
  const isNative = Capacitor.isNativePlatform();

  const uploadPhoto = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({
        title: t("profileSheet.invalidFileTitle"),
        description: t("profileSheet.invalidFileDesc"),
        variant: "destructive",
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: t("profileSheet.fileTooLargeTitle"),
        description: t("profileSheet.fileTooLargeDesc"),
        variant: "destructive",
      });
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      };

      const presignedRes = await fetch(apiUrl("/api/uploads/request-url"), {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          name: file.name,
          size: file.size,
          contentType: file.type,
        }),
      });

      if (!presignedRes.ok) {
        const errData = await presignedRes.json().catch(() => ({}));
        throw new Error(
          errData.error || `Failed to get upload URL (${presignedRes.status})`,
        );
      }

      const { uploadURL, objectPath } = await presignedRes.json();

      const uploadRes = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });

      if (!uploadRes.ok)
        throw new Error(`Failed to upload image (${uploadRes.status})`);

      const updateHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        ...getAuthHeaders(),
      };

      const updateRes = await fetch(apiUrl("/api/users/profile-photo"), {
        method: "PUT",
        headers: updateHeaders,
        credentials: "include",
        body: JSON.stringify({ profilePhotoUrl: objectPath }),
      });

      if (!updateRes.ok) {
        const errData = await updateRes.json().catch(() => ({}));
        throw new Error(
          errData.error || `Failed to update profile (${updateRes.status})`,
        );
      }

      await refreshUser();

      toast({
        title: t("profileSheet.photoUpdatedTitle"),
        description: t("profileSheet.photoUpdatedDesc"),
      });
    } catch (error: any) {
      console.error("Photo upload error:", error);
      toast({
        title: t("profileSheet.uploadFailedTitle"),
        description: error.message || t("profileSheet.uploadFailedDesc"),
        variant: "destructive",
      });
    } finally {
      setIsUploadingPhoto(false);
      setShowPhotoOptions(false);
    }
  };

  const handleCapacitorPhoto = async (source: CameraSource) => {
    try {
      const image = await CapacitorCamera.getPhoto({
        quality: 80,
        allowEditing: true,
        resultType: CameraResultType.DataUrl,
        source,
      });

      if (image.dataUrl) {
        const response = await fetch(image.dataUrl);
        const blob = await response.blob();
        const file = new File([blob], `profile-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        await uploadPhoto(file);
      }
    } catch (error: any) {
      if (error.message !== "User cancelled photos app") {
        console.error("Camera error:", error);
        toast({
          title: t("profileSheet.cameraErrorTitle"),
          description: t("profileSheet.cameraErrorDesc"),
          variant: "destructive",
        });
      }
      setShowPhotoOptions(false);
    }
  };

  const handleFileInput = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (file) {
      await uploadPhoto(file);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePhotoTap = () => {
    if (isNative) {
      setShowPhotoOptions(true);
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setLocation("/welcome");
  };

  const handleRestorePurchases = async () => {
    toast({
      title: t("profileSheet.restoringTitle"),
      description: t("profileSheet.restoringDesc"),
    });

    try {
      const { restorePurchases } = await import("@/lib/storekit");
      const results = await restorePurchases();
      const successful = results.filter((r) => r.success);
      if (successful.length > 0) {
        toast({
          title: t("profileSheet.restoredTitle"),
          description: t("profileSheet.restoredDesc"),
        });
      } else {
        toast({
          title: t("profileSheet.restoreCompleteTitle"),
          description: t("profileSheet.restoreCompleteDesc"),
        });
      }
    } catch (error) {
      toast({
        title: t("profileSheet.restoreFailedTitle"),
        description: t("profileSheet.restoreFailedDesc"),
        variant: "destructive",
      });
    }
  };

  // "/terms" stays in-app so navigation is kept.
  const LEGAL_ROUTES = ["/privacy-policy", "/terms-of-service"];

  const handleMenuItemClick = (item: (typeof menuItems)[0]) => {
    if (item.action === "restorePurchases") {
      handleRestorePurchases();
    } else if (item.action === "contactSupport") {
      window.open(`mailto:${supportEmail}?subject=${appName} Feedback`, "_blank");
    } else if (item.route) {
      if (item.route === "/select-builder" && !canAccessMealBuilders(user)) {
        requestUpgrade({ requiredTier: "meal-builders", featureName: t("menu.mealBuilderExchange") });
        return;
      }
      setSheetOpen(false);
      if (LEGAL_ROUTES.includes(item.route)) {
        window.location.href = item.route;
      } else {
        setLocation(item.route);
      }
    }
  };

  const handleDeleteAccount = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(apiUrl("/api/auth/delete-account"), {
        method: "DELETE",
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to delete account");
      }

      logout();
      setUser(null);
      setLocation("/welcome");

      toast({
        title: t("profileSheet.accountDeletedTitle"),
        description: t("profileSheet.accountDeletedDesc"),
      });
    } catch (error: any) {
      console.error("Delete account error:", error);
      toast({
        title: t("common.error"),
        description:
          error.message || t("profileSheet.deleteFailedDesc"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Check if user is a Pro Care client (restricted from changing builder)
  const isProCareClient =
    user?.isProCare &&
    !["admin", "coach", "physician", "trainer"].includes(
      user?.professionalRole || user?.role || "",
    );

  // Hide MPM coach marketplace for members of partner orgs with partnerMarketplace: false
  const showMarketplace = useOrgFlag("partnerMarketplace");

  const menuItems = [
    // Personal
    {
      title: t("menu.myProfile"),
      description: t("menu.myProfileDesc"),
      icon: User,
      route: "/profile",
      testId: "menu-my-profile",
    },
    {
      title: t("menu.aiCoaching"),
      description: t("menu.aiCoachingDesc"),
      icon: Sparkles,
      route: "/coaching-preferences",
      testId: "menu-coaching-preferences",
    },
    {
      title: t("menu.language"),
      description: t("menu.languageDesc"),
      icon: Globe,
      route: "/language-preferences",
      testId: "menu-language-preferences",
    },
    {
      title: t("menu.contactSupport"),
      description: t("menu.contactSupportDesc"),
      icon: LifeBuoy,
      action: "contactSupport",
      testId: "menu-contact-support",
    },

    // Product
    ...(!isProCareClient
      ? [
          {
            title: t("menu.mealBuilderExchange"),
            description: t("menu.mealBuilderExchangeDesc"),
            icon: Utensils,
            route: "/select-builder",
            testId: "menu-change-builder",
          },
        ]
      : []),

    {
      title: t("businessCenter.pillars.academy"),
      description: t("businessCenter.pillars.academyDesc"),
      icon: GraduationCap,
      route: "/academy",
      testId: "menu-academy",
    },
    {
      title: t("menu.appLibrary"),
      description: t("menu.appLibraryDesc"),
      icon: Video,
      route: "/learn",
      testId: "menu-app-library",
    },
    {
      title: t("menu.teamMPM"),
      description: t("menu.teamMPMDesc"),
      icon: MessageCircle,
      route: "/founders",
      testId: "menu-about",
    },
    // Billing
    {
      title: t("menu.subscription"),
      description: t("menu.subscriptionDesc"),
      icon: CreditCard,
      route: "/pricing",
      testId: "menu-subscription",
    },

    {
      title: t("menu.restorePurchases"),
      description: t("restoreDesc"),
      icon: RefreshCcw,
      action: "restorePurchases",
      testId: "menu-restore-purchases",
    },

    // Legal
    {
      title: t("privacySecurity"),
      description: t("managePrivacy"),
      icon: Shield,
      route: "/privacy",
      testId: "menu-privacy",
    },

    {
      title: t("termsOfService"),
      description: t("reviewTerms"),
      icon: FileText,
      route: "/terms",
      testId: "menu-terms",
    },
  ];

  return (
    <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
      <SheetTrigger asChild onClick={() => setSheetOpen(true)}>{children}</SheetTrigger>
      <SheetContent closeStyle="pill" className="bg-gradient-to-br from-black/75 via-orange-900/80 to-black/75 border-l border-white/10 backdrop-blur-xl overflow-y-auto pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader>
          <SheetTitle className="text-white">{t("shell.myHub")}</SheetTitle>
          <SheetDescription className="text-white/70">
            {t("yourPersonalSpace")}
          </SheetDescription>
        </SheetHeader>

        {/* User Info Section */}
        <div className="mt-6 p-4 bg-black/30 backdrop-blur-sm border border-white/10 rounded-xl">
          <h3 className="text-white font-semibold truncate">{userName}</h3>
          {userEmail && (
            <p className="text-white/70 text-sm truncate">{userEmail}</p>
          )}

          {/* App Version — web shows update awareness, native shows quiet date only */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-green-400 font-semibold">{t("appVersion")}</span>
            {isNative ? (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-lime-500/20 border border-lime-500/50 text-lime-300">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-lime-400" />
                {t("upToDate")}
              </span>
            ) : hasUpdate ? (
              <button
                type="button"
                onClick={() => window.location.reload()}
                aria-label={releaseCopy("Refresh now")}
                title={t("updateAvailable")}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-300"
              >
                <RefreshCcw className="h-3 w-3" />
                {releaseCopy("Refresh now")}
              </button>
            ) : (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-lime-500/15 border border-lime-500/30 text-lime-400">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-lime-400" />
                {t("upToDate")}
              </span>
            )}
          </div>
        </div>

        {pending && (
          <UpdateBanner
            key={`${user?.id ?? "guest"}:${releaseId}`}
            show={pending}
            releaseNotes={releaseNotes}
            releaseId={releaseId}
            accountId={user?.id}
            inline
          />
        )}

        {/* Meal Reminders */}
        <div className="mt-4">
          <MealReminderPanelFrame isNative={isNative} label={t("mealReminders.title")}>
            <MealReminders />
          </MealReminderPanelFrame>
        </div>

        {/* Menu Items */}
        <div className="mt-6 space-y-2">
          {menuItems.filter((item) => item.testId !== "menu-find-coach" || showMarketplace).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.testId}
                onClick={() => handleMenuItemClick(item)}
                className="w-full flex items-center gap-2 p-2 bg-black/20 hover:bg-black/40 border border-white/10 rounded-lg transition-all group"
                data-testid={item.testId}
              >
                <Icon className="h-4 w-4 text-orange-400" />
                <div className="flex-1 text-left">
                  <p className="text-white font-medium text-xs">{item.title}</p>
                  <p className="text-white/60 text-[10px]">
                    {item.description}
                  </p>
                </div>
                <ChevronRight className="h-3 w-3 text-white/40 group-hover:text-white/70 transition-colors" />
              </button>
            );
          })}
        </div>

        <WalkthroughSettings />

        {/* Font Size Selector */}
        <div className="mt-4 p-4 bg-black/30 backdrop-blur-sm border border-white/10 rounded-xl">
          <p className="text-sm text-white/70 mb-3">{t("textSize")}</p>
          <div className="flex gap-2">
            {(["standard", "large", "xl"] as const).map((size) => (
              <button
                key={size}
                onClick={() => setFontSize(size)}
                className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all ${
                  fontSize === size
                    ? "bg-orange-500 text-white"
                    : "bg-white/10 text-white/70"
                }`}
              >
                {size === "standard" ? "A" : size === "large" ? "A+" : "A++"}
              </button>
            ))}
          </div>
        </div>

        {/* Narration Speed Selector */}
        <LegacyNarration><div className="mt-3 p-4 bg-black/30 backdrop-blur-sm border border-white/10 rounded-xl">
          <p className="text-sm text-white/70 mb-3">{t("narrationSpeed")}</p>
          <div className="flex gap-2">
            {(["0.75", "1.0", "1.25", "1.5"] as const).map((speed) => (
              <button
                key={speed}
                onClick={() => setNarrationSpeed(speed as NarrationSpeed)}
                className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all ${
                  narrationSpeed === speed
                    ? "bg-orange-500 text-white"
                    : "bg-white/10 text-white/70"
                }`}
              >
                {speed === "1.0" ? "1×" : `${speed}×`}
              </button>
            ))}
          </div>
        </div></LegacyNarration>

        <div className="mt-6 pt-6 border-t border-white/10">
          {/* Logout Button */}
          <Button
            onClick={handleLogout}
            variant="outline"
            className="w-full bg-orange-700/90 border-orange-600 text-white hover:text-white mb-3"
            data-testid="button-logout"
          >
            <LogOut className="h-4 w-4 mr-2" />
            {t("menu.signOut")}
          </Button>

          {/* Delete Account */}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                className="w-full bg-red-900/50 hover:bg-red-800 border-red-600/50 text-red-300 hover:text-white"
                data-testid="button-delete-account"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t("profileSheet.deleteAccount")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="bg-black/95 border border-white/20 text-white">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-white">
                  {t("profileSheet.deleteDialogTitle")}
                </AlertDialogTitle>
                <AlertDialogDescription className="text-white/70 space-y-2">
                  <p>
                    {t("profileSheet.deleteDialogIntro")}
                  </p>
                  <ul className="list-disc list-inside text-sm space-y-1 mt-2">
                    <li>{t("profileSheet.deleteItemAccount")}</li>
                    <li>{t("profileSheet.deleteItemMeals")}</li>
                    <li>{t("profileSheet.deleteItemBiometrics")}</li>
                    <li>{t("profileSheet.deleteItemBilling")}</li>
                  </ul>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="bg-white/10 text-white border-white/20 hover:bg-white/20">
                  {t("common.cancel")}
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleDeleteAccount}
                  disabled={isDeleting}
                  className="bg-red-600 hover:bg-red-700 text-white"
                  data-testid="button-confirm-delete"
                >
                  {isDeleting ? t("profileSheet.deleting") : t("profileSheet.deleteMyAccount")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SheetContent>
    </Sheet>
  );
}
