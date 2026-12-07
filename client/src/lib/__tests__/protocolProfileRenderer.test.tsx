/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { ProtocolProfileRenderer } from "../../components/healthProtocols/ProtocolProfileRenderer";
import type {
  ProtocolProfileSectionDefinition,
  ProtocolProfileValues,
} from "../../components/healthProtocols/protocolProfileTypes";

const sections: readonly ProtocolProfileSectionDefinition[] = [
  {
    id: "example",
    labelKey: "Profile",
    descriptionKey: "Profile description",
    fields: [
      {
        id: "status",
        kind: "single",
        labelKey: "Current status",
        descriptionKey: "Choose one",
        options: [
          { value: "active", labelKey: "Active" },
          { value: "unknown", labelKey: "Unknown" },
        ],
      },
      {
        id: "concerns",
        kind: "multiple",
        labelKey: "Current concerns",
        options: [
          { value: "first", labelKey: "First concern" },
          { value: "second", labelKey: "Second concern" },
        ],
      },
    ],
  },
];

function setup(
  values: ProtocolProfileValues = {},
  flags: { readOnly?: boolean; disabled?: boolean } = {},
) {
  const onFieldChange = jest.fn();
  const view = render(
    <ProtocolProfileRenderer
      sections={sections}
      values={values}
      translate={(key) => key}
      onFieldChange={onFieldChange}
      {...flags}
    />,
  );
  return { ...view, onFieldChange };
}

function control(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

test("renders accessible single and multiple choice groups", () => {
  setup();
  expect(screen.getByRole("group", { name: "Current status" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Current concerns" })).toBeTruthy();
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
});

test("unanswered fields remain unanswered without automatic changes", () => {
  const { onFieldChange } = setup();
  expect(screen.getAllByRole("radio").every(
    input => !(input as HTMLInputElement).checked,
  )).toBe(true);
  expect(screen.getAllByRole("checkbox").every(
    input => !(input as HTMLInputElement).checked,
  )).toBe(true);
  expect(onFieldChange).not.toHaveBeenCalled();
});

test("single choice reports only the selected field and value", () => {
  const { onFieldChange } = setup({ status: "active" });
  expect(control("Active").checked).toBe(true);
  fireEvent.click(control("Unknown"));
  expect(onFieldChange).toHaveBeenCalledTimes(1);
  expect(onFieldChange).toHaveBeenCalledWith("status", "unknown");
});

test("multiple choice adds a selection without mutating saved values", () => {
  const concerns = Object.freeze(["first"]);
  const values = Object.freeze({ concerns });
  const { onFieldChange } = setup(values);
  fireEvent.click(control("Second concern"));
  expect(onFieldChange).toHaveBeenCalledWith(
    "concerns", ["first", "second"],
  );
  expect(values.concerns).toEqual(["first"]);
});

test("multiple choice removes only the selected option", () => {
  const { onFieldChange } = setup({
    concerns: ["first", "second"],
  });
  fireEvent.click(control("First concern"));
  expect(onFieldChange).toHaveBeenCalledWith("concerns", ["second"]);
});

test("removing the final selection reports an explicit empty array", () => {
  const { onFieldChange } = setup({ concerns: ["first"] });
  fireEvent.click(control("First concern"));
  expect(onFieldChange).toHaveBeenCalledWith("concerns", []);
});

test.each([{ readOnly: true }, { disabled: true }])(
  "blocked controls preserve visible selections and reject changes: %j",
  flags => {
    const { onFieldChange } = setup({
      status: "active",
      concerns: ["first"],
    }, flags);
    expect(control("Active").checked).toBe(true);
    expect(control("First concern").checked).toBe(true);
    for (const input of [
      ...screen.getAllByRole("radio"),
      ...screen.getAllByRole("checkbox"),
    ]) {
      expect((input as HTMLInputElement).disabled).toBe(true);
      fireEvent.click(input);
    }
    expect(onFieldChange).not.toHaveBeenCalled();
  },
);

test("all visible profile copy passes through the translation function", () => {
  const translate = jest.fn((key: string) => `translated:${key}`);
  render(
    <ProtocolProfileRenderer
      sections={sections}
      values={{}}
      translate={translate}
      onFieldChange={jest.fn()}
    />,
  );
  for (const key of [
    "Profile",
    "Profile description",
    "Current status",
    "Choose one",
    "Active",
    "Unknown",
    "Current concerns",
    "First concern",
    "Second concern",
  ]) {
    expect(translate).toHaveBeenCalledWith(key);
    expect(screen.getByText(`translated:${key}`)).toBeTruthy();
  }
});

test("separate renderer instances have independent radio groups", () => {
  const props = {
    sections,
    values: {},
    translate: (key: string) => key,
    onFieldChange: jest.fn(),
  };
  render(
    <>
      <ProtocolProfileRenderer {...props} />
      <ProtocolProfileRenderer {...props} />
    </>,
  );
  const radios = screen.getAllByRole("radio") as HTMLInputElement[];
  expect(radios[0].name).toBe(radios[1].name);
  expect(radios[2].name).toBe(radios[3].name);
  expect(radios[0].name).not.toBe(radios[2].name);
});

test("authoritative value updates are reflected without emitting changes", () => {
  const { rerender, onFieldChange } = setup({ status: "active" });
  rerender(
    <ProtocolProfileRenderer
      sections={sections}
      values={{ status: "unknown", concerns: ["second"] }}
      translate={(key) => key}
      onFieldChange={onFieldChange}
    />,
  );
  expect(control("Active").checked).toBe(false);
  expect(control("Unknown").checked).toBe(true);
  expect(control("Second concern").checked).toBe(true);
  expect(onFieldChange).not.toHaveBeenCalled();
});
