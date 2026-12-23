/** @jest-environment jsdom */

import i18n from "@/i18n";

import {
  businessCardPresentation,
  INITIAL_BUSINESS_CARD_STATE,
  resolveBusinessCardState,
} from "../businessCardState";

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const english = i18n.getFixedT("en");
const spanish = i18n.getFixedT("es");

describe("More page organization card state", () => {
  test("initial and remounted state never offers organization purchase", () => {
    const firstMount = businessCardPresentation(INITIAL_BUSINESS_CARD_STATE, english);
    const remount = businessCardPresentation(INITIAL_BUSINESS_CARD_STATE, english);

    expect(firstMount.title).toBe("Checking Organization Access");
    expect(firstMount.destination).toBeNull();
    expect(remount.title).not.toBe("Start Your Organization");
  });

  test("active organization opens the dashboard", async () => {
    const state = await resolveBusinessCardState(async () =>
      response({ business: { name: "My Org", seatLimit: 10 }, usedSeats: 2 }),
    );
    expect(businessCardPresentation(state, english)).toMatchObject({
      title: "Open Organization Dashboard",
      destination: "/business-organizations",
    });
  });

  test("multiple organizations open the organization hub", async () => {
    const state = await resolveBusinessCardState(async (path) => {
      if (path === "/api/business/mine") {
        return response({ business: { name: "Selected Org", seatLimit: 10 }, usedSeats: 2 });
      }
      if (path === "/api/business/workspace/options") {
        return response({
          organizations: [
            { id: "org-a", name: "Organization A", role: "admin", locations: [{ id: "a", name: "Main" }] },
            { id: "org-b", name: "Organization B", role: "admin", locations: [{ id: "b", name: "Main" }] },
          ],
        });
      }
      return response({}, 404);
    });
    expect(businessCardPresentation(state, english)).toMatchObject({
      title: "Open Organization Hub",
      description: "2 organizations · Choose a workspace",
      destination: "/business-organizations",
    });
  });

  test("incomplete organization offers setup completion", async () => {
    const responses = [
      response({}, 404),
      response({}, 403),
      response({}, 404),
      response({
        exists: true,
        status: "pending_billing",
        name: "My Org",
        callerRole: "owner",
      }),
    ];
    const state = await resolveBusinessCardState(async () => responses.shift()!);
    expect(businessCardPresentation(state, english)).toMatchObject({
      title: "Complete Organization Setup",
      destination: "/business/start",
    });
  });

  test("authoritatively confirmed no organization offers creation", async () => {
    const responses = [
      response({}, 404),
      response({}, 403),
      response({}, 404),
      response({ exists: false, status: null, name: null }),
    ];
    const state = await resolveBusinessCardState(async () => responses.shift()!);
    expect(businessCardPresentation(state, english)).toMatchObject({
      title: "Start Your Organization",
      destination: "/business/start",
    });
  });

  test.each([
    ["unauthorized", async () => response({}, 401)],
    ["server failure", async () => response({}, 500)],
    ["network failure", async () => { throw new Error("offline"); }],
  ])("%s check does not offer the purchase CTA", async (_label, finalRequest) => {
    let calls = 0;
    const state = await resolveBusinessCardState(async () => {
      calls += 1;
      if (calls < 3) return response({}, 404);
      return finalRequest();
    });
    const presentation = businessCardPresentation(state, english);
    expect(presentation.title).toBe("Organization Access Unavailable");
    expect(presentation.destination).toBeNull();
  });
});

describe("Organization card bilingual presentation", () => {
  test.each([
    ["loading", "Verificando acceso a la organización", null],
    ["error", "Acceso a la organización no disponible", null],
    ["none", "Crea tu organización", "/business/start"],
    ["pilot-ready", "Abrir centro de organizaciones", "/business-organizations"],
  ] as const)("localizes %s without changing navigation", (state, title, destination) => {
    const en = businessCardPresentation({ state }, english);
    const es = businessCardPresentation({ state }, spanish);

    expect(es.title).toBe(title);
    expect(es.description).not.toBe(en.description);
    expect(es.destination).toBe(destination);
    expect(en.destination).toBe(destination);
  });

  test("localizes multiple organizations and preserves the count", () => {
    const state = {
      state: "active",
      mode: "owner",
      name: "My Perfect Meals",
      organizationCount: 2,
    } as const;

    expect(businessCardPresentation(state, spanish)).toEqual({
      title: "Abrir centro de organizaciones",
      description: "2 organizaciones · Selecciona un espacio de trabajo",
      destination: "/business-organizations",
    });

    expect(businessCardPresentation(state, english).description)
      .toBe("2 organizations · Choose a workspace");
  });

  test("preserves stored organization names", () => {
    const state = {
      state: "active",
      mode: "member",
      name: "My Perfect Meals",
      organizationCount: 1,
    } as const;

    expect(businessCardPresentation(state, spanish)).toEqual({
      title: "Abrir panel de la organización",
      description: "My Perfect Meals · Clientes y miembros del equipo",
      destination: "/business-organizations",
    });
  });

  test("localizes incomplete setup without changing the destination", () => {
    const state = {
      state: "incomplete",
      mode: "owner",
      name: "My Perfect Meals",
    } as const;

    expect(businessCardPresentation(state, spanish)).toEqual({
      title: "Completar configuración de la organización",
      description: "My Perfect Meals · Configuración antes del pago",
      destination: "/business/start",
    });
  });
});


describe("Pending pilot discovery", () => {
  test.each(["en", "es"])(
    "approved pending pilot opens Organization Hub in %s without an existing organization",
    async (language) => {
      const request = jest.fn(async (path: string) => {
        switch (path) {
          case "/api/business/mine":
            return response({}, 404);
          case "/api/business/membership":
            return response({}, 403);
          case "/api/business/workspaces":
            return response({
              workspaces: [{
                authorizationId: "fixture-authorization",
                organizationName: "Fixture Organization",
                action: "setup",
                status: "approved",
                professionalCapacity: 5,
                clientCapacity: 30,
                durationDays: 30,
              }],
            });
          default:
            throw new Error("Unexpected request: " + path);
        }
      });

      const state = await resolveBusinessCardState(request);
      const presentation = businessCardPresentation(
        state,
        i18n.getFixedT(language),
      );

      expect(state).toEqual({ state: "pilot-ready" });
      expect(presentation.destination).toBe("/business-organizations");
      expect(presentation.title).toBe(
        language === "es"
          ? "Abrir centro de organizaciones"
          : "Open Organization Hub",
      );
      expect(request.mock.calls.map(([path]) => path)).toEqual([
        "/api/business/mine",
        "/api/business/membership",
        "/api/business/workspaces",
      ]);
    },
  );

  test("non-setup workspace does not establish pending pilot eligibility", async () => {
    const request = jest.fn(async (path: string) => {
      switch (path) {
        case "/api/business/mine":
          return response({}, 404);
        case "/api/business/membership":
          return response({}, 403);
        case "/api/business/workspaces":
          return response({
            workspaces: [{
              authorizationId: null,
              action: "open",
            }],
          });
        case "/api/business/check-status":
          return response({}, 503);
        default:
          throw new Error("Unexpected request: " + path);
      }
    });

    const state = await resolveBusinessCardState(request);

    expect(state).toEqual({ state: "error" });
    expect(businessCardPresentation(state, english).destination).toBeNull();
    expect(businessCardPresentation(state, spanish).destination).toBeNull();
    expect(request).toHaveBeenCalledWith("/api/business/check-status");
  });
});


describe("Historical organization recovery", () => {
  test("retains Hub access for previous owners with no active organization", async () => {
    const responses = [
      response({}, 404),
      response({}, 403),
      response({}, 404),
      response({
        exists: false,
        status: null,
        name: null,
        hasPreviousOrganization: true,
      }),
    ];

    const state = await resolveBusinessCardState(
      async () => responses.shift()!,
    );

    expect(state).toEqual({ state: "recovery" });
    expect(businessCardPresentation(state, english)).toEqual({
      title: "Open Organization Hub",
      description: "Manage previous organizations, reconnect or view historical revenue",
      destination: "/business-organizations",
    });
    expect(businessCardPresentation(state, spanish)).toEqual({
      title: "Abrir centro de organizaciones",
      description: "Gestiona organizaciones anteriores, vuelve a conectarlas o consulta los ingresos históricos",
      destination: "/business-organizations",
    });
  });

  test("preserves active organization navigation with historical ownership", async () => {
    const responses = [
      response({}, 404),
      response({}, 403),
      response({}, 404),
      response({
        exists: true,
        status: "active",
        name: "Current Organization",
        callerRole: "admin",
        hasPreviousOrganization: true,
      }),
    ];

    const state = await resolveBusinessCardState(
      async () => responses.shift()!,
    );

    expect(state.state).toBe("active");
    expect(businessCardPresentation(state, english).destination)
      .toBe("/business-organizations");
  });
});
