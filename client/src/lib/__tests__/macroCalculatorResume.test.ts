import { macroCalculatorStorageKeys, readMacroCalculatorResumeStep } from "../macroCalculatorResume";

function store(values: Record<string, string>) {
  return { getItem: (key: string) => values[key] ?? null };
}

test("fresh account ignores browser-wide late steps and settings", () => {
  const storage = store({ macro_guided_step: "starch", macro_calculator_settings: '{"age":30}' });
  expect(readMacroCalculatorResumeStep(storage, "new-account", false, false)).toBe("entry");
  expect(macroCalculatorStorageKeys("new-account").settings).not.toBe("macro_calculator_settings");
});

test("accounts cannot restore each other's draft or step", () => {
  const a = macroCalculatorStorageKeys("account-a");
  const b = macroCalculatorStorageKeys("account-b");
  expect(a.settings).not.toBe(b.settings);
  expect(a.step).not.toBe(b.step);
  const storage = store({ [a.step]: "clinicalContext" });
  expect(readMacroCalculatorResumeStep(storage, "account-b", false, false)).toBe("entry");
  expect(readMacroCalculatorResumeStep(storage, "account-a", true, false)).toBe("clinicalContext");
});

test("a late resume requires this account's draft, and done requires server-confirmed targets", () => {
  const key = macroCalculatorStorageKeys("account").step;
  expect(readMacroCalculatorResumeStep(store({ [key]: "starch" }), "account", false, false)).toBe("entry");
  expect(readMacroCalculatorResumeStep(store({ [key]: "starch" }), "account", true, false)).toBe("starch");
  for (const complete of [false, null]) {
    expect(readMacroCalculatorResumeStep(store({ [key]: "done" }), "account", true, complete)).toBe("entry");
  }
  expect(readMacroCalculatorResumeStep(store({ [key]: "done" }), "account", true, true)).toBe("done");
});

test("invalid values and unavailable storage start safely; legacy mode is unchanged", () => {
  expect(readMacroCalculatorResumeStep(store({ macro_guided_step: "starch" }), null, false, null)).toBe("starch");
  expect(readMacroCalculatorResumeStep(store({ macro_guided_step: "bad-step" }), null, false, null)).toBe("entry");
  expect(readMacroCalculatorResumeStep({ getItem: () => { throw new Error("unavailable"); } }, "account", true, false)).toBe("entry");
});

test("disposable Test Harness personas and existing users cannot leak Macro Calculator drafts or steps", () => {
  const personaA = macroCalculatorStorageKeys("devtest-persona-a");
  const personaB = macroCalculatorStorageKeys("devtest-persona-b");
  const existingUser = macroCalculatorStorageKeys("existing-user-1");

  expect(new Set([personaA.settings, personaB.settings, existingUser.settings]).size).toBe(3);
  expect(new Set([personaA.step, personaB.step, existingUser.step]).size).toBe(3);

  const storage = store({
    [personaA.settings]: JSON.stringify({
      age: 42,
      clinicalContextResponse: "yes",
      clinicalContextCategories: ["testosterone_therapy"],
    }),
    [personaA.step]: "clinicalContext",
  });

  expect(readMacroCalculatorResumeStep(storage, "devtest-persona-a", true, false)).toBe("clinicalContext");
  expect(readMacroCalculatorResumeStep(storage, "devtest-persona-b", false, false)).toBe("entry");
  expect(readMacroCalculatorResumeStep(storage, "existing-user-1", false, false)).toBe("entry");
});

test("accounts with server-confirmed saved targets reopen directly to the saved calculator view", () => {
  const key = macroCalculatorStorageKeys("devtest-saved-user").step;
  // After saving, sessionStorage step is cleared — returning must open "done", not "entry".
  expect(readMacroCalculatorResumeStep(store({}), "devtest-saved-user", true, true)).toBe("done");
  expect(readMacroCalculatorResumeStep(store({}), "devtest-saved-user", false, true)).toBe("done");
  // An abandoned "entry" step on a saved account also returns to the saved calculator view.
  expect(readMacroCalculatorResumeStep(store({ [key]: "entry" }), "devtest-saved-user", true, true)).toBe("done");
  // Mid-recalculation steps still resume where the user left off.
  expect(readMacroCalculatorResumeStep(store({ [key]: "starch" }), "devtest-saved-user", true, true)).toBe("starch");
});
