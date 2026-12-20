const mockActiveContext = jest.fn();
const mockExecute = jest.fn();
const mockSelect = jest.fn();
const mockState = jest.fn();
jest.mock("../db", () => ({ db: { execute: (...args: any[]) => mockExecute(...args), select: (...args: any[]) => mockSelect(...args) } }));
jest.mock("../services/nutritionContext/getActiveNutritionContext", () => ({ getActiveNutritionContext: (...args: any[]) => mockActiveContext(...args) }));
jest.mock("../services/hydration/hydrationCenterService", () => ({ resolveHydrationCenterState: (...args: any[]) => mockState(...args) }));
jest.mock("../services/hydration/liquidNutritionProtocolService", () => ({ getCurrentLiquidNutritionProtocol: jest.fn(async () => null) }));
import { createHydrationHelp, getHydrationHubState } from "../services/hydration/hydrationHubService";

const generic = { id: "option-1", barrierCode: "taste", optionKey: "flavor-forward", title: "Make it more appealing", description: "Try a fresh, unsweetened flavor direction.", destinationType: "beverage_creator", createdAt: "2026-10-05T12:00:00Z" };
const originalNode = process.env.NODE_ENV;
beforeEach(() => {
  process.env.NODE_ENV = "development";
  delete process.env.REPLIT_DEPLOYMENT;
  delete process.env.VITE_IS_PRODUCTION_PROJECT;
  mockExecute.mockReset();
  mockState.mockReset();
  mockActiveContext.mockResolvedValue({ envelope: { oncologySupportContext: { enabled: true, source: "self", symptoms: ["mouth_sensitivity"], emphasis: { highProteinNutrientDensity: true } } } });
});
afterAll(() => { process.env.NODE_ENV = originalNode; });
test("actual help service resolves authoritative context and adapts output, not persisted settings", async () => {
  mockExecute
    .mockResolvedValueOnce({ rows: [{ consented: true }] })
    .mockResolvedValueOnce({ rows: [generic] }).mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ ...generic, id: "option-2" }] }).mockResolvedValueOnce({ rows: [] });
  const options = await createHydrationHelp({ userId: "test-subject", barriers: ["taste"], preferences: { flavor: "citrus" } });
  expect(mockActiveContext).toHaveBeenCalledWith("test-subject");
  expect(options[0].description).toMatch(/Skip citrus/);
  expect(generic.description).not.toMatch(/Skip citrus/);
  // Stored SQL contains the generic option, not a second symptom record.
  expect(JSON.stringify(mockExecute.mock.calls[1][0])).not.toContain("mouth_sensitivity");
  expect(JSON.stringify(mockExecute.mock.calls[1][0])).not.toContain("Current tolerance guidance");
});
test("read/reload reprojects saved generic options; OFF clears guidance and preserves clinical numeric state", async () => {
  const policy = { status: "ACTIVE", clinicianDirectiveId: "fixture-directive" };
  mockSelect.mockReturnValue({ from: () => ({ where: () => ({ orderBy: async () => [] }) }) });
  mockState.mockImplementation(async (input: any) => {
    input.onNutritionContextResolved(await mockActiveContext(input.subjectUserId));
    return { numericPolicy: policy, totalLoggedMl: 0, history: [] };
  });
  const seed = () => {
    mockExecute.mockResolvedValueOnce({ rows: [{ consented: true, preferences: {} }] })
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [generic] }).mockResolvedValueOnce({ rows: [] });
  };
  const input = { subjectUserId: "test-subject", localDate: "2026-10-05", timezone: "America/Chicago", access: { authenticatedUserId: "test-subject", subjectUserId: "test-subject", mode: "self", authorizationStatus: "allowed" } as any };
  seed();
  const first = await getHydrationHubState(input);
  expect(first.interventions[0].description).toMatch(/Skip citrus/);
  expect(first.numericPolicy).toBe(policy);
  mockActiveContext.mockResolvedValue({ envelope: { oncologySupportContext: { enabled: false, source: "self", symptoms: ["mouth_sensitivity"], emphasis: { highProteinNutrientDensity: true } } } });
  seed();
  const off = await getHydrationHubState(input);
  expect(off.interventions[0].description).toBe(generic.description);
  expect(off.numericPolicy).toBe(policy);
});
test("missing consent still blocks before any personalized context or options", async () => {
  mockActiveContext.mockClear();
  mockExecute.mockResolvedValueOnce({ rows: [] });
  await expect(createHydrationHelp({ userId: "test-subject", barriers: ["taste"], preferences: {} })).rejects.toThrow("CONSENT_REQUIRED");
  expect(mockActiveContext).not.toHaveBeenCalled();
});


test("repeated barrier selections generate only one suggestion per option per request", async () => {
  const sparkling = {
    ...generic,
    id: "sparkling-1",
    barrierCode: "carbonation",
    optionKey: "sparkling-choice",
    title: "Use a sparkling option",
    destinationType: "guidance",
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    mockExecute
      .mockResolvedValueOnce({ rows: [{ consented: true }] })
      .mockResolvedValueOnce({
        rows: [{ ...sparkling, id: `sparkling-${attempt}` }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const options = await createHydrationHelp({
      userId: "test-subject",
      barriers: ["carbonation", "carbonation"],
      preferences: {},
    });

    expect(options).toHaveLength(1);
    expect(options[0].optionKey).toBe("sparkling-choice");
  }

  // Per request: consent, one intervention insert, one event insert.
  expect(mockExecute).toHaveBeenCalledTimes(6);
});

test("hub reload displays only the newest instance of each suggestion", async () => {
  mockSelect.mockReturnValue({
    from: () => ({ where: () => ({ orderBy: async () => [] }) }),
  });
  mockState.mockResolvedValue({
    numericPolicy: { status: "TRACK_ONLY" },
    totalLoggedMl: 0,
    history: [],
  });

  const newest = {
    ...generic,
    id: "sparkling-newest",
    barrierCode: "carbonation",
    optionKey: "sparkling-choice",
    title: "Use a sparkling option",
    destinationType: "guidance",
    createdAt: "2026-10-05T14:00:00Z",
  };

  const older = {
    ...newest,
    id: "sparkling-older",
    createdAt: "2026-10-05T12:00:00Z",
  };

  mockExecute
    .mockResolvedValueOnce({ rows: [{ consented: true, preferences: {} }] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [newest, older, generic] })
    .mockResolvedValueOnce({ rows: [] });

  const state = await getHydrationHubState({
    subjectUserId: "test-subject",
    localDate: "2026-10-05",
    timezone: "America/Chicago",
    access: {
      authenticatedUserId: "test-subject",
      subjectUserId: "test-subject",
      mode: "self",
      authorizationStatus: "allowed",
    } as any,
  });

  expect(state.interventions.map(option => option.optionKey))
    .toEqual(["sparkling-choice", "flavor-forward"]);

  expect(state.interventions[0].id).toBe("sparkling-newest");
  expect(state.numericPolicy).toEqual({ status: "TRACK_ONLY" });

  expect(JSON.stringify(mockExecute.mock.calls[2][0]))
    .toContain("DISTINCT ON (option_key)");
});
