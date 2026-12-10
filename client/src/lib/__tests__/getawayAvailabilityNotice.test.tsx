/** @jest-environment jsdom */
import React from "react";
import i18n from "@/i18n";
import { act, cleanup, render, screen } from "@testing-library/react";
import GetawayAvailabilityNotice from "@/components/away-from-home/GetawayAvailabilityNotice";
import type { GetawayAvailability } from "@shared/getawayAvailability";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

afterEach(cleanup);

const availability: GetawayAvailability = {
  status: "listings_found",
  summary: "Possible listings near the requested terminal; ask staff to confirm access.",
  preferences: { cuisine: "Korean", diets: ["vegan"] },
  restaurants: [{
    name: "Fixture Dining",
    address: "Ontario International Airport area",
    menuStatus: "unverified",
    menuNote: "No verified menu; confirm ingredients and preparation with staff.",
  }],
};

test("lists restaurant evidence and saved preferences without certifying terminal access or menu safety", () => {
  render(<GetawayAvailabilityNotice availability={availability} />);
  expect(screen.getByRole("region", { name: "Possible dining listings" })).toBeTruthy();
  expect(screen.getByText("Fixture Dining")).toBeTruthy();
  expect(screen.getByText(availability.restaurants[0].address)).toBeTruthy();
  expect(screen.getByText(/Preferences considered: Korean · Vegan/)).toBeTruthy();
  expect(screen.getByText("Location and menu need confirmation.")).toBeTruthy();
  expect(screen.getByText(availability.restaurants[0].menuNote)).toBeTruthy();
});

test.each(["unavailable", "no_matches_found", "location_required"] as const)(
  "%s displays the supplied uncertainty explanation, not invented restaurant listings", status => {
    const summary = "Search information is incomplete; this does not prove no suitable food exists.";
    render(<GetawayAvailabilityNotice availability={{ ...availability, status, summary, restaurants: [] }} />);
    expect(screen.getByText(summary)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("Fixture Dining")).toBeNull();
  },
);


const structuredAvailability: GetawayAvailability = {
  ...availability,
  preferences: {
    cuisine: "american",
    diets: ["low_carb", "vegan"],
  },
  summaryMessage: {
    key: "getawayAvailability.listingsFound",
    params: { location: "LAX Terminal 6" },
  },
  restaurants: [{
    ...availability.restaurants[0],
    menuMessage: {
      key: "getawayAvailability.menuUnverified",
    },
  }],
};

test.each(["en", "es"])(
  "%s consolidates repetitive unverified listing paragraphs while keeping names, addresses, and preferences",
  async language => {
    await i18n.changeLanguage(language);

    const before = JSON.stringify(structuredAvailability);
    render(
      <GetawayAvailabilityNotice availability={structuredAvailability} />
    );

    const preferences = [
      i18n.t("restaurant.cuisineLabels.american"),
      i18n.t("editProfile.dietOptions.low_carb"),
      i18n.t("editProfile.dietOptions.vegan"),
    ].join(" · ");

    expect(screen.getByText(
      language === "es"
        ? "La ubicación y el menú necesitan confirmación."
        : "Location and menu need confirmation."
    )).toBeTruthy();

    expect(screen.getByText(
      language === "es"
        ? `Preferencias consideradas: ${preferences}`
        : `Preferences considered: ${preferences}`
    )).toBeTruthy();

    expect(screen.queryByText(i18n.t(
      "getawayAvailability.listingsFound",
      { location: "LAX Terminal 6", preferences }
    ))).toBeNull();

    expect(screen.queryByText(i18n.t(
      "getawayAvailability.menuUnverified"
    ))).toBeNull();

    expect(screen.getByText("Fixture Dining")).toBeTruthy();
    expect(screen.getByText(
      structuredAvailability.restaurants[0].address
    )).toBeTruthy();

    expect(screen.queryByText(
      structuredAvailability.summary
    )).toBeNull();

    expect(JSON.stringify(structuredAvailability)).toBe(before);
  }
);

test("Spanish safely handles missing translation parameters on non-listings states", async () => {
  await i18n.changeLanguage("es");

  render(<GetawayAvailabilityNotice availability={{
    ...structuredAvailability,
    status: "no_matches_found",
    restaurants: [],
    summaryMessage: {
      key: "getawayAvailability.noMatches",
      params: {},
    },
  }} />);

  expect(screen.getByText(i18n.t(
    "getawayAvailability.legacyNoMatches"
  ))).toBeTruthy();

  expect(screen.queryByText(structuredAvailability.summary)).toBeNull();
});

test("unsupported translation identifiers use localized fallback on non-listings states", async () => {
  await i18n.changeLanguage("es");

  render(<GetawayAvailabilityNotice availability={{
    ...structuredAvailability,
    status: "unavailable",
    restaurants: [],
    summaryMessage: {
      key: "getawayAvailability.unsupportedFixture",
    },
  }} />);

  expect(screen.getByText(i18n.t(
    "getawayAvailability.legacyUnavailable"
  ))).toBeTruthy();

  expect(screen.queryByText(
    "getawayAvailability.unsupportedFixture"
  )).toBeNull();
});

test("language switching preserves existing availability data", async () => {
  const before = JSON.stringify(structuredAvailability);

  const { rerender } = render(
    <GetawayAvailabilityNotice availability={structuredAvailability} />
  );

  expect(screen.getByText("Location and menu need confirmation.")).toBeTruthy();

  await act(async () => {
    await i18n.changeLanguage("es");
  });

  rerender(
    <GetawayAvailabilityNotice availability={structuredAvailability} />
  );

  expect(screen.getByText("La ubicación y el menú necesitan confirmación.")).toBeTruthy();
  expect(screen.queryByText("Location and menu need confirmation.")).toBeNull();
  expect(JSON.stringify(structuredAvailability)).toBe(before);
});


test("Spanish renders verified published chain-menu distinction while keeping confirmation notice", async () => {
  await i18n.changeLanguage("es");

  const fixture: GetawayAvailability = {
    ...structuredAvailability,
    restaurants: [{
      ...structuredAvailability.restaurants[0],
      menuStatus: "published",
      menuMessage: {
        key: "getawayAvailability.menuCandidates",
        params: { items: "Lentils" },
      },
    }],
  };

  const before = JSON.stringify(fixture);
  render(<GetawayAvailabilityNotice availability={fixture} />);

  expect(screen.getByText(
    "Posibles opciones del menú publicado de la cadena: Lentils. Aún deben confirmarse los ingredientes, la idoneidad clínica y la disponibilidad en este establecimiento."
  )).toBeTruthy();

  expect(screen.getByText(
    "La ubicación y el menú necesitan confirmación."
  )).toBeTruthy();

  expect(JSON.stringify(fixture)).toBe(before);
});

test("Spanish renders verified legacy menu notice when legacy note is present", async () => {
  await i18n.changeLanguage("es");

  const before = JSON.stringify(availability);
  render(<GetawayAvailabilityNotice availability={availability} />);

  expect(screen.getByText(
    "La información guardada del menú requiere confirmación. Consulta con el restaurante sobre la disponibilidad actual, los ingredientes, la preparación y la idoneidad para tus requisitos alimentarios y clínicos."
  )).toBeTruthy();

  expect(screen.getByText("Fixture Dining")).toBeTruthy();
  expect(screen.getByText(
    "La ubicación y el menú necesitan confirmación."
  )).toBeTruthy();

  expect(JSON.stringify(availability)).toBe(before);
});
