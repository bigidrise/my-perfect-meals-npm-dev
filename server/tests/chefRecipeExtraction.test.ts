/** @jest-environment node */
import type OpenAI from "openai";
import { extractChefRecipe } from "../services/chefRecipeExtraction";
import {
  chefRecipeExtractionInputSchema,
} from "../../shared/chefAuthoredRecipe";

const draft = {
  title: "Signature Chicken",
  servings: 4,
  ingredients: [
    { quantity: "12", unit: "oz", name: "chicken", notes: "" },
    { quantity: "1 1/2", unit: "tbsp", name: "butter", notes: "" },
  ],
  instructions: ["Season the chicken.", "Cook in butter."],
};

function mockClient(value: unknown, finishReason = "stop") {
  const create = jest.fn().mockResolvedValue({
    choices: [{
      message: { content: JSON.stringify(value) },
      finish_reason: finishReason,
    }],
  });
  return {
    create,
    client: {
      chat: { completions: { create } },
    } as unknown as OpenAI,
  };
}

test("extracts one original recipe preserving quantities and yield", async () => {
  const { create, client } = mockClient(draft);

  const result = await extractChefRecipe(client, {
    inputType: "text",
    content: "Signed chef recipe",
  });

  expect(result).toEqual(draft);
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].messages[0].content)
    .toContain("Do not create variations");
});

test("does not invent a missing yield", async () => {
  const incomplete = { ...draft, servings: null };
  const { client } = mockClient(incomplete);

  expect(await extractChefRecipe(client, {
    inputType: "voice",
    content: "My chicken recipe",
  })).toEqual(incomplete);
});

test("supports recipe photography", async () => {
  const { create, client } = mockClient(draft);

  await extractChefRecipe(client, {
    inputType: "upload",
    imageBase64: "data:image/jpeg;base64,AAAA",
  });

  expect(create.mock.calls[0][0].messages[1].content[1])
    .toMatchObject({ type: "image_url" });
});

test("rejects invalid or empty input", () => {
  expect(chefRecipeExtractionInputSchema.safeParse({
    inputType: "text", content: "",
  }).success).toBe(false);

  expect(chefRecipeExtractionInputSchema.safeParse({
    inputType: "upload", imageBase64: "https://example.com",
  }).success).toBe(false);
});

test("rejects truncated extraction", async () => {
  const { client } = mockClient(draft, "length");

  await expect(extractChefRecipe(client, {
    inputType: "text", content: "Recipe",
  })).rejects.toThrow("RECIPE_EXTRACTION_INCOMPLETE");
});
