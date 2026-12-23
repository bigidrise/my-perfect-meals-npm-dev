/** @jest-environment jsdom */
import React from "react";
import { act, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { useConsumerCopy } from "@/i18n/useConsumerCopy";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";

const keys = Object.keys(en.studioMessages) as
  (keyof typeof en.studioMessages)[];

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

test("English and Spanish messaging catalogs have complete parity", () => {
  expect(Object.keys(es.studioMessages).sort()).toEqual(
    Object.keys(en.studioMessages).sort()
  );

  expect(keys.length).toBeGreaterThanOrEqual(38);

  for (const key of keys) {
    const english = en.studioMessages[key];
    const spanish = es.studioMessages[key];

    expect(english.trim()).not.toBe("");
    expect(spanish.trim()).not.toBe("");
    // "Original" has the same spelling in English and Spanish.
    if (key === "original") {
      expect(spanish).toBe("Original: {{text}}");
    } else {
      expect(spanish).not.toBe(english);
    }

    expect((spanish.match(/\{\{[^}]+\}\}/g) ?? []).sort()).toEqual(
      (english.match(/\{\{[^}]+\}\}/g) ?? []).sort()
    );
  }
});

test.each(["en", "es"])(
  "all messaging keys resolve through real i18n in %s",
  async language => {
    await i18n.changeLanguage(language);

    const catalog = language === "es"
      ? es.studioMessages
      : en.studioMessages;

    for (const key of keys) {
      expect(i18n.exists(`studioMessages.${key}`, {
        ns: "translation",
        lng: language,
        fallbackLng: false,
      })).toBe(true);

      const expected = catalog[key]
        .replace("{{date}}", "SYNTHETIC_DATE")
        .replace("{{text}}", "SYNTHETIC_TRANSCRIPT");

      expect(i18n.t(`studioMessages.${key}`, {
        ns: "translation",
        date: "SYNTHETIC_DATE",
        text: "SYNTHETIC_TRANSCRIPT",
      })).toBe(expected);
    }
  }
);

function ConsumerExample() {
  const { t } = useConsumerCopy("dashboard");

  return (
    <div data-testid="consumer-message">
      {t("studioMessages.videoDeleted", { ns: "translation" })}
    </div>
  );
}

function ProfessionalExample() {
  const { t } = useTranslation();

  return (
    <div data-testid="professional-message">
      {t("studioMessages.professionalVideoRetention")}
    </div>
  );
}

test("consumer and professional translation hooks follow language changes", async () => {
  render(
    <>
      <ConsumerExample />
      <ProfessionalExample />
    </>
  );

  expect(screen.getByTestId("consumer-message"))
    .toHaveTextContent(en.studioMessages.videoDeleted);

  expect(screen.getByTestId("professional-message"))
    .toHaveTextContent(en.studioMessages.professionalVideoRetention);

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  expect(screen.getByTestId("consumer-message"))
    .toHaveTextContent(es.studioMessages.videoDeleted);

  expect(screen.getByTestId("professional-message"))
    .toHaveTextContent(es.studioMessages.professionalVideoRetention);

  await act(async () => {
    await i18n.changeLanguage("en");
  });

  expect(screen.getByTestId("consumer-message"))
    .toHaveTextContent(en.studioMessages.videoDeleted);

  expect(screen.getByTestId("professional-message"))
    .toHaveTextContent(en.studioMessages.professionalVideoRetention);
});

test.each(["en", "es"])(
  "retention notices preserve the 15-minute duration in %s",
  async language => {
    await i18n.changeLanguage(language);

    for (const key of [
      "clientVideoRetention",
      "professionalVideoRetention",
    ]) {
      expect(i18n.t(`studioMessages.${key}`, {
        ns: "translation",
      })).toMatch(/\b15\b/);
    }
  }
);
