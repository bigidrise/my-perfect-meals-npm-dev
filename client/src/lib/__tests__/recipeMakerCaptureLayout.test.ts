import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync(
  path.join(process.cwd(), "client/src/components/InspirationCaptureModal.tsx"),
  "utf8",
);

describe("Recipe Maker capture layout contract", () => {
  it("places Recipe Maker help above the title in Development and Production", () => {
    const topHelp = source.indexOf('data-testid="recipe-maker-top-help"');
    const headerMatch = /<DialogHeader\b[^>]*>/.exec(source);
    const header = headerMatch?.index ?? -1;

    expect(topHelp).toBeGreaterThan(0);
    expect(header).toBeGreaterThan(0);
    expect(topHelp).toBeLessThan(header);
    expect(source.slice(topHelp, header)).toContain('featureKey="recipeMaker"');
    expect(source.slice(topHelp - 150, topHelp)).toContain(
      '!isSmartScan && profileType === "human"',
    );
    expect(source).not.toContain("isDevelopmentRuntime");
    expect(source.match(/featureKey="recipeMaker"/g)).toHaveLength(1);
  });

  it("uses three mobile columns with wrapping labels and matching button heights", () => {
    expect(source).toContain("grid grid-cols-3 gap-2");
    expect(source).toContain("[&_button]:h-8");
    expect(source).toContain("[&_button]:px-1");
    expect(source).toContain("[&_button]:whitespace-normal");
    expect(source).toContain("[&_button]:leading-tight");
    expect(source).toContain("env(safe-area-inset-top, 0px)");
    expect(source).toContain("max-h-[90vh] overflow-y-auto");
  });

  it("opens written recipe entry using the existing text mode", () => {
    const start = source.indexOf('active={mode === "text"}');
    const end = source.indexOf("</PillButton>", start);
    const pill = source.slice(start, end);

    expect(pill).toContain('data-testid="recipe-maker-from-scratch"');
    expect(pill).toContain('switchMode("text")');
    expect(pill).toContain('t("inspiration.cookFromScratch")');
    expect(pill).not.toContain("Coming soon");
    expect(source).toContain('data-testid="recipe-maker-written-entry"');
    expect(source).toContain('data-testid="recipe-maker-written-recipe"');
    expect(source).toContain('data-testid="recipe-maker-written-next"');
    expect(source).toContain('advanceToOptions(undefined, textInput.trim())');
    expect(source).toContain('type InputMode = "camera" | "upload" | "voice" | "text"');
  });

  it("allows recipe dictation without automatically generating or replacing existing text", () => {
    expect(source).toContain('data-testid="recipe-maker-dictate"');
    expect(source).toContain("const existingRecipe = recipeDictation ? textInput.trimEnd()");
    expect(source).toContain("setTextInput([existingRecipe, transcript]");
    expect(source).toContain("speechRef.current !== recognition");
    expect(source).toContain('disabled={isListening || !textInput.trim()}');
    expect(source).toContain('"es-ES" : "en-US"');
    expect(source).toContain("if (!open) stopListening()");
  });

  it("retains photo and camera inputs and their existing change handlers", () => {
    expect(source).toContain('onClick={() => switchMode("upload")}');
    expect(source).toContain('onClick={() => switchMode("camera")}');
    expect(source).toContain('onChange={(e) => { switchMode("upload"); handleUploadCapture(e); }}');
    expect(source).toContain('onChange={(e) => { switchMode("camera"); handleCameraCapture(e); }}');
    expect(source).toContain('capture="environment"');
    expect(source.indexOf('data-testid="recipe-maker-from-scratch"')).toBeLessThan(
      source.indexOf('{mode === "upload" && ('),
    );
  });
});
