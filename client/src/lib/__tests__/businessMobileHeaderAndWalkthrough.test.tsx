/** @jest-environment jsdom */
import React from "react";
import { render, screen } from "@testing-library/react";

jest.mock("wouter", () => ({
  useLocation: jest.fn(() => ["/business-center/partners", jest.fn()]),
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

jest.mock("@/hooks/useIsDesktop", () => ({
  useIsDesktop: () => false,
}));

jest.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", isAdmin: false } }),
}));

jest.mock("@/components/walkthrough/WalkthroughControls", () => ({
  WalkthroughPageButton: () => <button type="button">Walkthrough</button>,
}));

jest.mock("@/components/partnerships/PartnershipsLandingView", () => ({
  PartnershipsLandingView: () => <div data-testid="partnerships-view" />,
}));

import PartnerProgramsHub from "@/pages/PartnerProgramsHub";
import { WalkthroughSpotlightOverlay } from "@/components/walkthrough/WalkthroughSpotlightOverlay";

describe("Business Suite mobile header & walkthrough safe-area clearance", () => {
  it("PartnerProgramsHub renders Back inline on mobile with no fixed top-0 header covering Personal Space", () => {
    const { container } = render(<PartnerProgramsHub />);
    expect(container.querySelector(".fixed.top-0")).toBeNull();
    expect(screen.getByRole("button", { name: /Back/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Walkthrough" })).toBeTruthy();
  });

  it("WalkthroughSpotlightOverlay clamps cardTop below iOS safe-area-inset-top", () => {
    const originalMatchMedia = window.matchMedia;
    const originalGetComputedStyle = window.getComputedStyle;
    const originalScrollIntoView = Element.prototype.scrollIntoView;

    window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as any;
    Element.prototype.scrollIntoView = jest.fn();

    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });

    const target = document.createElement("div");
    document.body.appendChild(target);
    target.getBoundingClientRect = () =>
      ({
        left: 16,
        top: 220,
        right: 374,
        bottom: 700,
        width: 358,
        height: 480,
        x: 16,
        y: 220,
        toJSON: () => {},
      }) as DOMRect;

    window.getComputedStyle = jest.fn((el: Element) => {
      if (
        el instanceof HTMLElement &&
        el.style.visibility === "hidden" &&
        el.style.position === "fixed"
      ) {
        return { paddingTop: "59px", paddingBottom: "34px" } as CSSStyleDeclaration;
      }
      return originalGetComputedStyle(el);
    }) as any;

    try {
      render(
        <WalkthroughSpotlightOverlay
          target={target}
          step={{
            id: "affiliate-card",
            target: "affiliate-card",
            titleKey: "businessPartners.affiliate.title",
            descriptionKey: "businessPartners.affiliate.description",
          }}
          index={2}
          total={8}
          onBack={jest.fn()}
          onNext={jest.fn()}
          onSkip={jest.fn()}
          onDisable={jest.fn()}
        />,
      );

      const dialog = screen.getByRole("dialog");
      const topPx = Number.parseFloat(dialog.style.top);
      // 59px safe-area-inset-top + 12px margin = 71px minimum clearance
      expect(topPx).toBeGreaterThanOrEqual(71);
    } finally {
      target.remove();
      window.matchMedia = originalMatchMedia;
      window.getComputedStyle = originalGetComputedStyle;
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
