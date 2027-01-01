import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getAuthHeaders } from "@/lib/auth";
import { apiUrl } from "@/lib/resolveApiBase";

interface Props {
  displayName: string;
  bio?: string | null;
  onSaved: (value: {
    displayName: string;
    bio: string | null;
  }) => void;
}

export default function ChefStudioBranding({
  displayName,
  bio,
  onSaved,
}: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState(displayName);
  const [about, setAbout] = useState(bio || "");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  async function save() {
    if (saving || name.trim().length < 2) return;
    setSaving(true);
    setStatus("");

    try {
      const response = await fetch(apiUrl("/api/creator/profile"), {
        method: "PATCH",
        headers: {
          ...getAuthHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          displayName: name,
          bio: about,
        }),
      });

      if (!response.ok) throw new Error("Save failed");

      const updated = await response.json();
      onSaved(updated);
      setStatus(t("chefBranding.saved"));
    } catch {
      setStatus(t("chefBranding.failed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="mb-4 rounded-xl border border-orange-500/30 bg-black/60 p-4">
      <summary className="cursor-pointer text-white font-semibold">
        {t("chefBranding.heading")}
      </summary>

      <div className="mt-4 space-y-3">
        <label className="block space-y-1 text-sm text-white">
          <span>{t("chefBranding.name")}</span>
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={80}
            className="w-full rounded-lg bg-white/10 border border-white/20 p-3"
          />
        </label>

        <label className="block space-y-1 text-sm text-white">
          <span>{t("chefBranding.bio")}</span>
          <textarea
            value={about}
            onChange={event => setAbout(event.target.value)}
            maxLength={600}
            rows={4}
            className="w-full rounded-lg bg-white/10 border border-white/20 p-3"
          />
        </label>

        <button
          type="button"
          disabled={saving || name.trim().length < 2}
          onClick={save}
          className="w-full rounded-lg bg-orange-600 p-3 font-semibold text-white disabled:opacity-50"
        >
          {t("chefBranding.save")}
        </button>

        <p role="status" className="text-sm text-white">
          {status}
        </p>
      </div>
    </details>
  );
}
