import { chatJson } from "../utils/openaiSafe";
import type { AITextWorkload } from "../lib/aiModelPolicy";

const mockCreate = jest.fn();

jest.mock("openai", () => ({
  __esModule: true,
  default: class {
    chat = {
      completions: {
        create: (...args: unknown[]) => mockCreate(...args),
      },
    };
  },
}));

const workloads: Array<[AITextWorkload, string, string]> = [
  ["coaching", "gpt-6.2-sol", "low"],
  ["mealGeneration", "gpt-6.1-terra", "low"],
  ["vision", "gpt-6.1-terra", "low"],
  ["background", "gpt-6-luna", "none"],
];

let previousKey: string | undefined;
let previousModel: string | undefined;

beforeEach(() => {
  previousKey = process.env.OPENAI_API_KEY;
  previousModel = process.env.OPENAI_TEXT_MODEL;

  process.env.OPENAI_API_KEY = "offline-synthetic-key";
  process.env.OPENAI_TEXT_MODEL = "gpt-4o-mini";

  mockCreate.mockReset();
  mockCreate.mockResolvedValue({
    choices: [{ message: { content: '{"ok":true}' } }],
  });
});

afterEach(() => {
  if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousKey;

  if (previousModel === undefined) delete process.env.OPENAI_TEXT_MODEL;
  else process.env.OPENAI_TEXT_MODEL = previousModel;
});

test.each(workloads)(
  "%s uses %s with compatible parameters",
  async (workload, model, effort) => {
    const result = await chatJson({
      workload,
      system: "Return valid JSON.",
      user: "Synthetic test only.",
      temperature: 0.3,
      maxRetries: 0,
    });

    expect(result).toEqual({ ok: true });
    expect(mockCreate).toHaveBeenCalledTimes(1);

    const [body, options] = mockCreate.mock.calls[0];

    expect(body.model).toBe(model);
    expect(body.reasoning_effort).toBe(effort);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages).toEqual([
      { role: "system", content: "Return valid JSON." },
      { role: "user", content: "Synthetic test only." },
    ]);

    if (effort === "none") {
      expect(body.temperature).toBe(0.3);
    } else {
      expect(body).not.toHaveProperty("temperature");
    }

    expect(options.maxRetries).toBe(0);
    expect(options.signal).toBeDefined();
  }
);
