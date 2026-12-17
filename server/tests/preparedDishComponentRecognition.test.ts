import {
  hasPreparedDishComponent,
} from "../services/allergyGuardrails";

describe("Shared bilingual prepared-dish component recognition", () => {
  test.each([
    ["Stir the gumbo and simmer.", "gumbo"],
    ["Serve the gumbo over rice.", "gumbo"],
    ["Simmer the paella until done.", "paella"],
    ["Blend the bisque until smooth.", "bisque"],
    ["Remover la paella.", "paella"],
    ["Servir la paella caliente.", "paella"],
    ["Cocinar el gumbo a fuego lento.", "gumbo"],
    ["Stir the satay before serving.", "satay"],
  ])(
    "ordinary dish reference remains permitted: %s",
    (instruction, dish) => {
      expect(
        hasPreparedDishComponent(instruction, dish)
      ).toBe(false);
    }
  );

  test.each([
    ["Add prepared gumbo base.", "gumbo"],
    ["Add commercial gumbo base.", "gumbo"],
    ["Add a jar of gumbo sauce.", "gumbo"],
    ["Add gumbo seasoning mix.", "gumbo"],
    ["Add a commercial mix for gumbo.", "gumbo"],
    ["Add gumbo cooking sauce.", "gumbo"],
    ["Add packaged paella mix.", "paella"],
    ["Add instant bisque powder.", "bisque"],
    ["Add prepared satay sauce.", "satay"],
    ["Add satay cooking paste.", "satay"],
    ["Agregar mezcla de paella.", "paella"],
    ["Agregar mezcla comercial de paella.", "paella"],
    ["Agregar una salsa preparada de gumbo.", "gumbo"],
    ["Añadir caldo concentrado de paella.", "paella"],
    ["Añadir paella preparada.", "paella"],
    ["Agregar salsa comercial para satay.", "satay"],
  ])(
    "unverified prepared component is recognized: %s",
    (instruction, dish) => {
      expect(
        hasPreparedDishComponent(instruction, dish)
      ).toBe(true);
    }
  );
});


describe("Massaman abbreviated component recognition", () => {
  test.each([
    "Massaman paste",
    "Add commercial Massaman paste.",
    "Add packaged Massaman curry paste.",
    "Add Massaman cooking sauce.",
    "Agregar pasta de massaman.",
    "Agregar pasta comercial de massaman.",
    "Añadir salsa de massaman.",
    "Añadir pasta de curry massaman.",
  ])("recognizes an unverified component: %s", text => {
    expect(
      hasPreparedDishComponent(text, "massaman curry")
    ).toBe(true);
  });

  test.each([
    "Massaman Curry",
    "Simmer the Massaman Curry.",
    "Serve Massaman Curry over rice.",
    "Cocinar el curry massaman.",
    "Servir el curry massaman caliente.",
    "Add tomato paste.",
    "Add sesame paste.",
    "Agregar pasta de tomate.",
    "Agregar pasta de sésamo.",
    "Serve without peanut oil.",
  ])("does not infer a Massaman component conflict: %s", text => {
    expect(
      hasPreparedDishComponent(text, "massaman curry")
    ).toBe(false);
  });
});
