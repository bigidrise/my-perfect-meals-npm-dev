/** @jest-environment jsdom */
import fs from "node:fs";
import ts from "typescript";
import i18n from "@/i18n";

const builders = [
  "WeeklyMealBoard",
  "pro/GeneralNutritionBuilder",
  "physician/AntiInflammatoryMenuBuilder",
  "physician/DiabeticMenuBuilder",
  "physician/GLP1MealBuilder",
];

function sourceFor(builder: string) {
  const file = `client/src/pages/${builder}.tsx`;
  return ts.createSourceFile(
    file, fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX
  );
}

function findNodes(source: ts.SourceFile, predicate: (node: ts.Node) => boolean) {
  const result: ts.Node[] = [];
  function visit(node: ts.Node) {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return result;
}

function evaluate(expression: string, scope: Record<string, unknown>) {
  const js = ts.transpileModule(`return (${expression});`, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
      alwaysStrict: false,
    },
  }).outputText;
  return new Function("scope", `with (scope) { ${js} }`)(scope);
}

afterEach(async () => {
  jest.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe.each(builders)("%s save persistence", builder => {
  const source = sourceFor(builder);

  test("never uses the legacy putWeekBoard save path", () => {
    expect(source.getFullText()).not.toMatch(/\bputWeekBoard\b/);
    expect(source.getFullText()).not.toContain("Delete sync failed");
  });

  test.each(["delete", "edit"])("Day-mode %s saves the correct meal list", action => {
    const handlers = findNodes(source, node =>
      ts.isJsxAttribute(node) &&
      node.name.getText(source) === "onUpdated" &&
      node.getText(source).includes("updatedDayLists") &&
      node.getText(source).includes("dayLists[key")
    );

    expect(handlers).toHaveLength(1);

    const attribute = handlers[0] as ts.JsxAttribute;
    const expression = (attribute.initializer as ts.JsxExpression).expression!;

    const meal = { id: "meal-1", title: "Original" };
    const other = { id: "meal-2", title: "Keep unchanged" };
    const edited = { ...meal, title: "Edited" };
    const dayLists = { lunch: [meal, other], snacks: [] };
    const board = { days: { "2026-12-10": dayLists } };
    const saveBoard = jest.fn(async () => {});
    const setBoard = jest.fn();
    const setDayLists = jest.fn((value, date, lists) => ({
      ...value, days: { ...value.days, [date]: lists },
    }));

    const callback = evaluate(expression.getText(source), {
      meal, idx: 0, key: "lunch", dayLists, board,
      activeDayISO: "2026-12-10",
      saveBoard, setBoard, setDayLists,
      boardRef: { current: board },
      checkLockedDay: () => false,
      clearAIMealsCache: jest.fn(),
    });

    callback(action === "delete" ? null : edited);

    expect(saveBoard).toHaveBeenCalledTimes(1);
    expect(setBoard).toHaveBeenCalledTimes(1);

    const expected = action === "delete"
      ? [other] : [edited, other];

    expect(saveBoard.mock.calls[0]).toEqual([
      { days: { "2026-12-10": { lunch: expected, snacks: [] } } },
    ]);
    expect(dayLists.lunch).toEqual([meal, other]);
  });

  test.each(["en", "es"])("%s failed save reports no confirmation", async language => {
    await i18n.changeLanguage(language);

    const declarations = findNodes(source, node =>
      ts.isVariableDeclaration(node) &&
      node.name.getText(source) === "saveBoard"
    );

    expect(declarations).toHaveLength(1);

    const declaration = declarations[0] as ts.VariableDeclaration;
    const callback = (declaration.initializer as ts.CallExpression).arguments[0];

    const toast = jest.fn();
    const setJustSaved = jest.fn();
    const setSaving = jest.fn();
    const clearDraft = jest.fn();
    const markClean = jest.fn();
    const saveToHook = jest.fn(async () => {
      throw new Error("Synthetic save failure");
    });

    jest.spyOn(console, "error").mockImplementation(() => {});

    const t = builder === "WeeklyMealBoard"
      ? i18n.getFixedT(language, "weeklyBoard")
      : i18n.getFixedT(language);

    const save = evaluate(callback.getText(source), {
      toast, t, setJustSaved, setSaving,
      clearDraft, markClean, saveToHook,
      uuidv4: () => "synthetic-operation",
      saveInFlightRef: { current: false },
      saveCompletedAtRef: { current: 0 },
    });

    await save({ days: {} });

    expect(saveToHook).toHaveBeenCalledTimes(1);
    expect(setJustSaved).toHaveBeenCalledWith(false);
    expect(setJustSaved).not.toHaveBeenCalledWith(true);
    expect(clearDraft).not.toHaveBeenCalled();
    expect(markClean).not.toHaveBeenCalled();
    expect(setSaving).toHaveBeenLastCalledWith(false);

    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({
      title: language === "es"
        ? "Guardado no confirmado" : "Save not confirmed",
      description: language === "es"
        ? "No se pudo confirmar el guardado de los cambios en tu plan de comidas. Revisa tu plan e inténtalo de nuevo."
        : "Your meal plan changes could not be confirmed. Please check your plan and try again.",
      variant: "destructive",
    });
  });
});
