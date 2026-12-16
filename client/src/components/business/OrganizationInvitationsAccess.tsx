import { useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { useTranslation } from "react-i18next";
import { localizeBusinessApiError } from "@/lib/businessApiErrors";
import { CalendarDays, Copy, Download, FileSpreadsheet, Loader2, Mail, QrCode, RefreshCw, Send, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { getAuthHeaders } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconPillOption } from "@/components/ui/icon-pill-option";

type Population = "client" | "professional";
type EntryMode = "one" | "paste" | "csv";
type InvitationContext = "standard" | "pilot";

interface Recipient {
  email: string;
  firstName?: string;
  lastName?: string;
}

interface ReviewResult {
  counts: { total: number; valid: number; duplicates: number; existingMembers: number; invalid: number };
  valid: Array<Recipient & { row: number; displayName: string | null }>;
  duplicates: Array<{ row: number; email: string; reason: string }>;
  existingMembers: Array<{ row: number; email: string; reason: string }>;
  invalid: Array<{ row: number; email: string; reason: string }>;
  capacity: number;
  availableCapacity: number;
  overCapacity: number;
}

interface InvitationSummary {
  id: string;
  email: string;
  status?: string;
  expiresAt: string;
  role?: string;
  token?: string;
}

interface Props {
  businessId: string;
  businessName: string;
  pilot: {
    id: string;
    professionalCapacity: number;
    clientCapacity: number;
    durationDays: number;
  } | null;
  isDesktop: boolean;
  teamInvitations: InvitationSummary[];
  patientInvitations: InvitationSummary[];
  onRefresh: () => void;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && quoted && line[index + 1] === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsv(text: string): Recipient[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((header) => header.toLowerCase().replace(/\s+/g, ""));
  const emailIndex = headers.indexOf("email");
  if (emailIndex < 0) throw new Error("CSV must include an Email column.");
  const firstIndex = headers.indexOf("firstname");
  const lastIndex = headers.indexOf("lastname");
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    return {
      email: cells[emailIndex] ?? "",
      firstName: firstIndex >= 0 ? cells[firstIndex] : undefined,
      lastName: lastIndex >= 0 ? cells[lastIndex] : undefined,
    };
  });
}

function parsePastedEmails(text: string): Recipient[] {
  return text
    .split(/[\n,;]+/)
    .map((email) => email.trim())
    .filter(Boolean)
    .map((email) => ({ email }));
}

export default function OrganizationInvitationsAccess({
  businessId,
  businessName,
  pilot,
  isDesktop,
  teamInvitations,
  patientInvitations,
  onRefresh,
}: Props) {
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  const displayLanguage = (i18n.resolvedLanguage || i18n.language || "en").startsWith("es") ? "es" : "en-US";

  const localizedStatus = (status?: string) => {
    const value = status || "pending";
    const supported = ["pending", "accepted", "expired", "cancelled", "delivery_failed"];
    return t(`organizationInvitations.status.${supported.includes(value) ? value : "unknown"}`);
  };

  const localizedCountLabel = (label: string) => {
    const supported = ["total", "valid", "duplicates", "existingMembers", "invalid"];
    return t(`organizationInvitations.review.counts.${supported.includes(label) ? label : "unknown"}`);
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [population, setPopulation] = useState<Population>("client");
  const [invitationContext, setInvitationContext] = useState<InvitationContext>("standard");
  const [mode, setMode] = useState<EntryMode>("one");
  const [role, setRole] = useState("client");
  const [accessDurationDays, setAccessDurationDays] = useState<7 | 14 | 30>(30);
  const [singleEmail, setSingleEmail] = useState("");
  const [singleFirstName, setSingleFirstName] = useState("");
  const [singleLastName, setSingleLastName] = useState("");
  const [pasted, setPasted] = useState("");
  const [csvRecipients, setCsvRecipients] = useState<Recipient[]>([]);
  const [csvName, setCsvName] = useState("");
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<{
    url: string;
    businessId: string;
    pilotId: string;
    days: 7 | 14 | 30;
  } | null>(null);
  const [generatedQr, setGeneratedQr] = useState<{
    sourceUrl: string;
    image: string;
  } | null>(null);
  const [qrVisible, setQrVisible] = useState(false);
  const linkActionRef = useRef(false);

  const currentLink =
    generatedLink &&
    generatedLink.businessId === businessId &&
    generatedLink.pilotId === pilot?.id &&
    generatedLink.days === accessDurationDays
      ? generatedLink
      : null;
  const qrDataUrl =
    currentLink && generatedQr?.sourceUrl === currentLink.url
      ? generatedQr.image
      : "";
  const currentQrVisible = qrVisible && Boolean(qrDataUrl);

  const [resendingToken, setResendingToken] = useState<string | null>(null);
  const [deletingToken, setDeletingToken] = useState<string | null>(null);

  const invitations = population === "client" ? patientInvitations : teamInvitations;
  const recipients = useMemo(() => {
    if (mode === "one") {
      return singleEmail.trim()
        ? [{ email: singleEmail, firstName: singleFirstName, lastName: singleLastName }]
        : [];
    }
    return mode === "paste" ? parsePastedEmails(pasted) : csvRecipients;
  }, [csvRecipients, mode, pasted, singleEmail, singleFirstName, singleLastName]);

  const selectPopulation = (next: Population) => {
    setPopulation(next);
    setRole(next === "client" ? "client" : "staff");
    setReview(null);
  };
  const usePilotContext = invitationContext === "pilot" && Boolean(pilot);

  const reviewRecipients = async () => {
    if (!usePilotContext) {
      const seen = new Set<string>();
      const valid: ReviewResult["valid"] = [];
      const duplicates: ReviewResult["duplicates"] = [];
      const invalid: ReviewResult["invalid"] = [];
      recipients.forEach((recipient, index) => {
        const email = recipient.email.trim().toLowerCase();
        const row = index + 1;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          invalid.push({ row, email, reason: "Valid email required." });
          return;
        }
        if (seen.has(email)) {
          duplicates.push({ row, email, reason: "Duplicate in this batch." });
          return;
        }
        seen.add(email);
        const displayName = [recipient.firstName, recipient.lastName].filter(Boolean).join(" ").trim() || null;
        valid.push({ ...recipient, email, row, displayName });
      });
      setReview({
        counts: {
          total: recipients.length,
          valid: valid.length,
          duplicates: duplicates.length,
          existingMembers: 0,
          invalid: invalid.length,
        },
        valid,
        duplicates,
        existingMembers: [],
        invalid,
        capacity: valid.length,
        availableCapacity: valid.length,
        overCapacity: 0,
      });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/business/pilots/${pilot!.id}/invitations/batch-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          recipients,
          populationType: population,
          participantRole: population === "client" ? "client" : role,
          trialDays: accessDurationDays,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw data;
      setReview(data);
    } catch (error) {
      toast({ title: t("organizationInvitations.review.failed"), description: localizeBusinessApiError(error, t, "batchInvite"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const sendInvitations = async () => {
    if (!review || review.counts.invalid || review.counts.duplicates || review.counts.existingMembers || review.overCapacity) return;
    setBusy(true);
    try {
      if (!usePilotContext) {
        let sent = 0;
        const failed: string[] = [];
        for (const recipient of review.valid) {
          const response = await fetch("/api/business/invite", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            credentials: "include",
            body: JSON.stringify({
              email: recipient.email,
              recipientName: recipient.displayName,
              invitationType: population === "client" ? "client" : "team_member",
              role: population === "client" ? "staff" : role === "provider" ? "physician" : role,
              trialDays: accessDurationDays,
              programName: "My Perfect Meals Complimentary Access",
              sendEmail: true,
            }),
          });
          const data = await response.json().catch(() => ({}));
          if (response.ok) sent += 1;
          else failed.push(t("organizationInvitations.notifications.recipientError", {
              email: recipient.email,
              message: localizeBusinessApiError(data, t, population === "client" ? "clientInvite" : "teamInvite"),
            }));
        }
        toast({
          title: t(failed.length ? "organizationInvitations.notifications.attention" : "organizationInvitations.notifications.sent"),
          description: failed.length
              ? `${t("organizationInvitations.notifications.partial", { sent, failed: failed.length })} ${failed[0]}`
              : t("organizationInvitations.notifications.sentCount", { count: sent }),
          variant: failed.length ? "destructive" : "default",
        });
        if (sent === 0) {
          onRefresh();
          return;
        }
        setReview(null);
        setSingleEmail("");
        setSingleFirstName("");
        setSingleLastName("");
        setPasted("");
        setCsvRecipients([]);
        setCsvName("");
        onRefresh();
        return;
      }
      const response = await fetch(`/api/business/pilots/${pilot!.id}/invitations/batch-send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({
          recipients: review.valid,
          populationType: population,
          participantRole: population === "client" ? "client" : role,
          trialDays: accessDurationDays,
        }),
      });
      const data = await response.json();
      if (!response.ok && response.status !== 207) throw data;
      toast({
        title: t(data.counts?.failed ? "organizationInvitations.notifications.attention" : "organizationInvitations.notifications.sent"),
        description: data.counts?.failed
            ? t("organizationInvitations.notifications.partial", {
                sent: data.counts?.sent ?? 0,
                failed: data.counts.failed,
              })
            : t("organizationInvitations.notifications.sentCount", { count: data.counts?.sent ?? 0 }),
        variant: data.counts?.failed ? "destructive" : "default",
      });
      setReview(null);
      setSingleEmail("");
      setSingleFirstName("");
      setSingleLastName("");
      setPasted("");
      setCsvRecipients([]);
      setCsvName("");
      onRefresh();
    } catch (error) {
      onRefresh();
      toast({ title: t("organizationInvitations.notifications.sendFailed"), description: localizeBusinessApiError(error, t, usePilotContext ? "batchInvite" : population === "client" ? "clientInvite" : "teamInvite"), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const createShareLink = async () => {
    if (!pilot || !usePilotContext || currentLink || busy || linkActionRef.current) return;

    linkActionRef.current = true;
    setBusy(true);
    setQrVisible(false);
    setGeneratedQr(null);

    try {
      const response = await fetch(`/api/clinic-pilot/links/${pilot.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ businessId, capacity: pilot.clientCapacity, accessDurationDays }),
      });
      const data = await response.json();

      if (!response.ok) {
        toast({
          title: t("organizationInvitations.link.unavailable"),
          description: localizeBusinessApiError(data, t, "clinicLink"),
          variant: "destructive",
        });
        return;
      }

      if (
        typeof data.joinPath !== "string" ||
        !/^\/join\/clinic#token=[a-f0-9]{64}$/.test(data.joinPath) ||
        data.accessDurationDays !== accessDurationDays
      ) {
        throw new Error("UNCONFIRMED_CLINIC_LINK");
      }

      setGeneratedLink({
        url: `${window.location.origin}${data.joinPath}`,
        businessId,
        pilotId: pilot.id,
        days: accessDurationDays,
      });

      toast({ title: t("organizationInvitations.link.created") });
    } catch {
      toast({
        title: t("organizationInvitations.link.unavailable"),
        description: t("organizationInvitations.link.failed"),
        variant: "destructive",
      });
    } finally {
      linkActionRef.current = false;
      setBusy(false);
    }
  };

  const copyShareLink = async () => {
    if (!currentLink || busy || linkActionRef.current) return;

    try {
      await navigator.clipboard.writeText(currentLink.url);
      toast({ title: t("organizationInvitations.link.copied") });
    } catch {
      toast({
        title: t("organizationInvitations.link.copyFailed"),
        variant: "destructive",
      });
    }
  };

  const toggleShareQr = async () => {
    if (!currentLink || busy || linkActionRef.current) return;

    if (currentQrVisible) {
      setQrVisible(false);
      return;
    }

    linkActionRef.current = true;
    setBusy(true);

    try {
      const image = await QRCode.toDataURL(
        currentLink.url,
        { width: 420, margin: 2 }
      );
      setGeneratedQr({
        sourceUrl: currentLink.url,
        image,
      });
      setQrVisible(true);
    } catch {
      setQrVisible(false);
      setGeneratedQr(null);
      toast({
        title: t("organizationInvitations.link.qrFailed"),
        variant: "destructive",
      });
    } finally {
      linkActionRef.current = false;
      setBusy(false);
    }
  };

  const resendInvitation = async (invitation: InvitationSummary) => {
    if (!invitation.token) {
      toast({ title: t("organizationInvitations.notifications.resendUnavailable"), description: t("organizationInvitations.notifications.resendUnavailableDescription"), variant: "destructive" });
      return;
    }
    setResendingToken(invitation.token);
    try {
      const response = await fetch(`/api/business/invitations/${invitation.token}/resend`, {
        method: "POST",
        headers: getAuthHeaders(),
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw data;
      toast({ title: t("organizationInvitations.notifications.resent"), description: t("organizationInvitations.notifications.resentDescription") });
      onRefresh();
    } catch (error) {
      onRefresh();
      toast({
        title: t("organizationInvitations.notifications.resendFailed"),
        description: localizeBusinessApiError(error, t, "resendInvite"),
        variant: "destructive",
      });
    } finally {
      setResendingToken(null);
    }
  };

  const deleteInvitation = async (invitation: InvitationSummary) => {
    if (!invitation.token) return;
    const confirmed = window.confirm(
      t("organizationInvitations.notifications.deleteConfirm", { email: invitation.email }),
    );
    if (!confirmed) return;

    setDeletingToken(invitation.token);
    try {
      const response = await fetch(`/api/business/invitations/${invitation.token}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw data;
      toast({ title: t("organizationInvitations.notifications.deleted"), description: t("organizationInvitations.notifications.deletedDescription", { email: invitation.email }) });
      onRefresh();
    } catch (error) {
      onRefresh();
      toast({
        title: t("organizationInvitations.notifications.deleteFailed"),
        description: localizeBusinessApiError(error, t, "cancelInvite"),
        variant: "destructive",
      });
    } finally {
      setDeletingToken(null);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob(["Email,First Name,Last Name\npatient@example.com,Jamie,Smith\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "my-perfect-meals-invitation-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleCsv = async (file: File) => {
    try {
      setCsvRecipients(parseCsv(await file.text()));
      setCsvName(file.name);
      setReview(null);
    } catch (error) {
      toast({ title: t("organizationInvitations.csv.readFailed"), description: t(
          error instanceof Error && error.message === "CSV must include an Email column."
            ? "organizationInvitations.csv.emailRequired"
            : "organizationInvitations.csv.invalid"
        ), variant: "destructive" });
    }
  };

  return (
    <>
      <Card className="border border-white/10 !bg-black/70 p-4 text-white shadow-2xl shadow-black/30 backdrop-blur-xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-300">{t("organizationInvitations.card.eyebrow")}</p>
            <h2 className="mt-1 text-lg font-bold">{t("organizationInvitations.card.title")}</h2>
            <p className="mt-1 text-sm text-white/85">
              {t("organizationInvitations.card.description", { businessName })}
            </p>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-500">
            {t("organizationInvitations.card.open")}
          </button>
        </div>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-5xl overflow-y-auto border border-orange-500/25 bg-gray-950 text-white"
          style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top, 0px))" }}
        >
          <DialogHeader>
            <DialogTitle>{t("organizationInvitations.dialog.title", { businessName })}</DialogTitle>
          </DialogHeader>

          <div className="mt-3 grid gap-5 lg:grid-cols-[1.3fr_0.7fr]">
            <section className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-1">
                <button onClick={() => selectPopulation("client")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${population === "client" ? "bg-orange-600" : "text-white/85"}`}>
                  {t("organizationInvitations.population.patients")}
                </button>
                <button onClick={() => selectPopulation("professional")} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${population === "professional" ? "bg-orange-600" : "text-white/85"}`}>
                  {t("organizationInvitations.population.professionals")}
                </button>
              </div>

              {pilot && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/85">{t("organizationInvitations.context.title")}</p>
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/30 p-1">
                    <button
                      type="button"
                      onClick={() => { setInvitationContext("standard"); setReview(null); }}
                      className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${invitationContext === "standard" ? "bg-white text-black" : "text-white/85"}`}
                    >
                      {t("organizationInvitations.context.standard")}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setInvitationContext("pilot"); setReview(null); }}
                      className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${invitationContext === "pilot" ? "bg-blue-600 text-white" : "text-white/85"}`}
                    >
                      {t("organizationInvitations.context.pilot")}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-white/80">
                    {invitationContext === "pilot"
                      ? t("organizationInvitations.context.pilotDescription")
                      : t("organizationInvitations.context.standardDescription")}
                  </p>
                </div>
              )}

              {population === "professional" && (
                <select aria-label={t("organizationInvitations.roles.label")} value={role} onChange={(event) => { setRole(event.target.value); setReview(null); }} className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm">
                  <option value="staff">{t("businessDashboard.roles.staff")}</option>
                  <option value="coach">{t("businessDashboard.roles.coach")}</option>
                  <option value="provider">{t("businessDashboard.roles.provider")}</option>
                  <option value="nurse">{t("businessDashboard.roles.nurse")}</option>
                </select>
              )}

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/85">{t("organizationInvitations.access.title")}</p>
                <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                  {([7, 14, 30] as const).map((days) => (
                    <IconPillOption
                      key={days}
                      icon={<CalendarDays className="h-5 w-5" />}
                      label={t("organizationInvitations.access.days", { count: days })}
                      type="button"
                      onClick={() => { setAccessDurationDays(days); setReview(null); setQrVisible(false); setGeneratedQr(null); }}
                      active={accessDurationDays === days}
                      variant="amber"
                    />
                  ))}
                </div>
                <p className="mt-2 text-xs text-white/80">
                  {t(population === "client" ? "organizationInvitations.access.patientStart" : "organizationInvitations.access.professionalStart")}
                </p>
              </div>

              <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
                <IconPillOption
                  icon={<UserPlus className="h-5 w-5" />}
                  label={t("organizationInvitations.mode.one")}
                  active={mode === "one"}
                  variant="amber"
                  onClick={() => { setMode("one"); setReview(null); }}
                />
                {isDesktop ? (
                  <>
                    <IconPillOption
                      icon={<Mail className="h-5 w-5" />}
                      label={t("organizationInvitations.mode.bulk")}
                      active={mode === "paste"}
                      variant="amber"
                      onClick={() => { setMode("paste"); setReview(null); }}
                    />
                    <IconPillOption
                      icon={<FileSpreadsheet className="h-5 w-5" />}
                      label={t("organizationInvitations.mode.csv")}
                      active={mode === "csv"}
                      variant="amber"
                      onClick={() => { setMode("csv"); setReview(null); }}
                    />
                  </>
                ) : (
                  <span className="rounded-full bg-blue-500/10 px-3 py-1.5 text-xs text-blue-200">{t("organizationInvitations.mode.desktopRecommended")}</span>
                )}
              </div>

              {mode === "one" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <input value={singleEmail} onChange={(event) => { setSingleEmail(event.target.value); setReview(null); }} type="email" placeholder={t("organizationInvitations.fields.email")} aria-label={t("organizationInvitations.fields.email")} className="sm:col-span-2 rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm" />
                  <input value={singleFirstName} onChange={(event) => setSingleFirstName(event.target.value)} placeholder={t("organizationInvitations.fields.firstName")} aria-label={t("organizationInvitations.fields.firstName")} className="rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm" />
                  <input value={singleLastName} onChange={(event) => setSingleLastName(event.target.value)} placeholder={t("organizationInvitations.fields.lastName")} aria-label={t("organizationInvitations.fields.lastName")} className="rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm" />
                </div>
              )}
              {mode === "paste" && isDesktop && (
                <textarea value={pasted} onChange={(event) => { setPasted(event.target.value); setReview(null); }} rows={8} placeholder={t("organizationInvitations.fields.paste")} aria-label={t("organizationInvitations.fields.paste")} className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm" />
              )}
              {mode === "csv" && isDesktop && (
                <div className="rounded-xl border border-dashed border-white/20 bg-white/5 p-5 text-center">
                  <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => event.target.files?.[0] && handleCsv(event.target.files[0])} />
                  <Upload className="mx-auto h-7 w-7 text-orange-300" />
                  <p className="mt-2 text-sm text-white/85">{csvName || t("organizationInvitations.csv.chooseFile")}</p>
                  <p className="mt-2 text-xs text-white/85">{t("organizationInvitations.csv.instructions")}</p>
                  <div className="mt-3 flex justify-center gap-2">
                    <button onClick={() => fileRef.current?.click()} className="rounded-lg bg-orange-600 px-3 py-2 text-xs font-semibold">{t("organizationInvitations.csv.choose")}</button>
                    <button onClick={downloadTemplate} className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold"><Download className="mr-1 inline h-3.5 w-3.5" />{t("organizationInvitations.csv.download")}</button>
                  </div>
                </div>
              )}

              {!review ? (
                <button disabled={busy || recipients.length === 0} onClick={reviewRecipients} className="w-full rounded-xl bg-orange-600 py-3 text-sm font-semibold disabled:opacity-40">
                  {recipients.length ? t("organizationInvitations.review.button", { count: recipients.length }) : t("organizationInvitations.review.buttonEmpty")}
                </button>
              ) : (
                <div className="space-y-3 rounded-xl border border-white/15 bg-white/5 p-4">
                  <h3 className="font-semibold">{t("organizationInvitations.review.title")}</h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {Object.entries(review.counts).map(([label, count]) => (
                      <div key={label} className="rounded-lg bg-black/30 p-2 text-center"><p className="text-lg font-bold">{count}</p><p className="text-xs capitalize text-white/80">{localizedCountLabel(label)}</p></div>
                    ))}
                  </div>
                  <p className="text-xs text-white/85">
                    {t("organizationInvitations.review.access", { days: accessDurationDays })}
                    {" · "}{usePilotContext ? t("organizationInvitations.review.pilotCapacity", { count: review.availableCapacity }) : t("organizationInvitations.review.standardInvitation")}
                  </p>
                  {(review.duplicates.length > 0 || review.existingMembers.length > 0 || review.invalid.length > 0 || review.overCapacity > 0) && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                      {t("organizationInvitations.review.resolve", { duplicates: review.duplicates.length, members: review.existingMembers.length, invalid: review.invalid.length, capacity: review.overCapacity })}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button onClick={() => setReview(null)} className="flex-1 rounded-xl bg-white/10 py-3 text-sm font-semibold">{t("common.edit")}</button>
                    <button disabled={busy || review.counts.invalid > 0 || review.counts.duplicates > 0 || review.counts.existingMembers > 0 || review.overCapacity > 0} onClick={sendInvitations} className="flex-1 rounded-xl bg-orange-600 py-3 text-sm font-semibold disabled:opacity-40"><Send className="mr-1 inline h-4 w-4" />{t("organizationInvitations.review.send")}</button>
                  </div>
                </div>
              )}

              {population === "client" && pilot && usePilotContext && (
                <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-4">
                  <h3 className="font-semibold">{t("organizationInvitations.link.title")}</h3>
                  <p className="mt-1 text-xs text-white/85">{t("organizationInvitations.link.description", { days: accessDurationDays })}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {!currentLink ? (
                      <button type="button" disabled={busy} onClick={createShareLink} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                        {t("organizationInvitations.link.generate")}
                      </button>
                    ) : (
                      <>
                        <button type="button" disabled={busy} onClick={copyShareLink} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                          <Copy className="mr-1 inline h-3.5 w-3.5" />
                          {t("organizationInvitations.link.copy")}
                        </button>
                        <button type="button" disabled={busy} aria-expanded={currentQrVisible} onClick={toggleShareQr} className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold disabled:opacity-50">
                          <QrCode className="mr-1 inline h-3.5 w-3.5" />
                          {currentQrVisible ? t("organizationInvitations.link.hideQr") : t("organizationInvitations.link.showQr")}
                        </button>
                      </>
                    )}
                  </div>
                  {currentLink && (
                    <>
                      <p className="mt-2 text-xs font-semibold text-green-300">
                        {t("organizationInvitations.link.created")}
                      </p>
                      <p className="mt-1 text-xs text-white/85">
                        {t("organizationInvitations.link.createdDuration", { days: currentLink.days })}
                      </p>
                      <p className="mt-2 text-xs text-white/85">
                        {t("organizationInvitations.link.saveReminder")}
                      </p>
                      {currentQrVisible && qrDataUrl && (
                        <img src={qrDataUrl} alt={t("organizationInvitations.link.qrAlt")} className="mx-auto mt-4 w-52 rounded-xl bg-white p-3" />
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            <aside className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold"><Users className="mr-1.5 inline h-4 w-4" />{t("organizationInvitations.status.title")}</h3>
                <span className="text-xs text-white/75">{t("organizationInvitations.status.total", { count: invitations.length })}</span>
              </div>
              {invitations.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-center text-sm text-white/75">{t("organizationInvitations.status.empty")}</div>
              ) : invitations.slice(0, 50).map((invitation) => (
                <div key={invitation.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <p className="truncate text-sm font-medium">{invitation.email}</p>
                  <div className="mt-1 flex justify-between text-xs text-white/75">
                    <span className="capitalize">{localizedStatus(invitation.status)}</span>
                    <span>{new Date(invitation.expiresAt).toLocaleDateString(displayLanguage)}</span>
                  </div>
                  {invitation.token && (invitation.status || "pending") !== "accepted" && (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {["pending", "expired", "delivery_failed"].includes(invitation.status || "pending") && (
                        <button
                          type="button"
                          onClick={() => resendInvitation(invitation)}
                          disabled={resendingToken === invitation.token || deletingToken === invitation.token}
                          className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
                        >
                          {resendingToken === invitation.token
                            ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                            : <RefreshCw className="mr-1 inline h-3.5 w-3.5" />}
                          {t("organizationInvitations.actions.resend")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteInvitation(invitation)}
                        disabled={deletingToken === invitation.token || resendingToken === invitation.token}
                        className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40"
                      >
                        {deletingToken === invitation.token
                          ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                          : <Trash2 className="mr-1 inline h-3.5 w-3.5" />}
                        {t("organizationInvitations.actions.delete")}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </aside>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}