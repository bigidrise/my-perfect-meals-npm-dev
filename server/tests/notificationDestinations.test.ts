/** Notification taps must reach a real page. No network, database or push service. */
import { readFileSync } from "node:fs";

const mockSend = jest.fn().mockResolvedValue({});
jest.mock("web-push", () => ({ __esModule: true, default: { setVapidDetails: jest.fn(), sendNotification: (...a: unknown[]) => mockSend(...a) } }));

const read = (path: string) => readFileSync(path, "utf8");
const router = read("client/src/components/Router.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const routes = [...router.matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]);

/** Runs the real service worker push and tap handlers against what was sent. */
async function tappedUrl(sent: string) {
  const handlers: Record<string, (event: any) => void> = {};
  let shown: any;
  const openWindow = jest.fn();
  const self = {
    addEventListener: (name: string, fn: (event: any) => void) => { handlers[name] = fn; },
    registration: { showNotification: (_t: string, options: any) => { shown = options; } },
    location: { origin: "https://app.invalid" },
  };
  new Function("self", "clients", "caches", "fetch", read("client/public/sw.js"))(
    self, { matchAll: async () => [], openWindow }, {}, jest.fn());
  let work: unknown;
  const waitUntil = (p: unknown) => { work = p; };
  handlers.push({ data: { json: () => JSON.parse(sent) }, waitUntil });
  handlers.notificationclick({ notification: { close() {}, data: shown.data }, waitUntil });
  await work;
  return openWindow.mock.calls[0][0] as string;
}

beforeAll(() => { process.env.VAPID_PUBLIC_KEY = "synthetic"; process.env.VAPID_PRIVATE_KEY = "synthetic"; });

it.each(["/dashboard?open=messages", "/dashboard", "/weekly", "/pro/clients", "/my-biometrics"])(
  "a nested %s address survives to the tap", async url => {
    const { sendPushToSubscription } = await import("../services/push");
    mockSend.mockClear();
    await sendPushToSubscription({}, { title: "t", body: "b", data: { url } });
    expect(await tappedUrl(mockSend.mock.calls[0][1])).toBe(url);
    expect(routes).toContain(url.split("?")[0]);
  });

it("every server notification address is a real page", () => {
  const sources = [
    "services/tabletNotificationService.ts", "services/pushNotificationService.ts", "services/cycleProtocolService.ts",
    "routes/proBoardRoutes.ts", "routes/proWeekBoard.ts", "routes/weekBoard.ts", "routes/studioRoutes.ts", "queue/notifyQueue.ts",
  ].map(file => read(`server/${file}`)).join("\n");
  const urls = [...sources.matchAll(/url:(?: payload\.url \|\|)? ["'](\/[^"']*)["']/g)].map(m => m[1].split("?")[0]);
  expect(urls.length).toBeGreaterThan(8);
  expect(urls.filter(url => !routes.includes(url))).toEqual([]);
});

it("the dashboard plan card and enrollment email point at real pages", () => {
  expect(read("server/routes/nutritionSummary.ts")).toContain('href: "/weekly-meal-board"');
  expect(read("server/services/emailService.ts")).toContain("`${appUrl}/business-center/affiliate/marketing/certification`");
  expect(routes).toContain("/weekly-meal-board");
  expect(routes).toContain("/business-center/affiliate/:pathId/certification");
});

it("never alerts a client about a private professional note", () => {
  const routesSource = read("server/routes/proTabletRoutes.ts");
  const noteRoute = routesSource.slice(routesSource.indexOf('router.post("/:clientId/note"'), routesSource.indexOf('router.', routesSource.indexOf('router.post("/:clientId/note"') + 10));
  expect(noteRoute).toContain('visibility: "professional_only"');
  expect(noteRoute).not.toMatch(/notify|push/i);
  // Intentionally shared messages still alert the client.
  expect(routesSource.match(/notifyClientOfMessage\(clientId\)/g)).toHaveLength(3);
});

it("companion help buttons open Ask Chef instead of the old assistant", () => {
  for (const page of ["CompanionNutritionHub", "companion/DogIngredientScanner", "companion/CatIngredientScanner", "companion/CompanionMealGenerator", "TipsStrategiesPage"]) {
    const source = read(`client/src/pages/${page}.tsx`);
    expect(source).not.toMatch(/useCopilot|openCopilot/);
    expect(source).toMatch(/askChefTopicUrl\(|"\/coach-corner\/home"/);
  }
});
