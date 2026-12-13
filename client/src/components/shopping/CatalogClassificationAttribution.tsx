import { useConsumerCopy } from "@/i18n/useConsumerCopy";

/** Attribution stays inside existing collapsed details, not another banner. */
export function CatalogClassificationAttribution() {
  const { t } = useConsumerCopy();
  return <p className="text-xs text-white">
    {t("Food classifications:")}{" "}
    <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" className="underline">{t("Open Food Facts")}</a>
    {" · "}<a href="https://opendatacommons.org/licenses/odbl/1.0/" target="_blank" rel="noreferrer" className="underline">{t("ODbL 1.0")}</a>
  </p>;
}
