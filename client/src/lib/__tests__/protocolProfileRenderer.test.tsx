/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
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

function control(label: string): HTMLButtonElement {
  return screen.getByRole("button", { name: label }) as HTMLButtonElement;
}

function isSelected(button: HTMLElement): boolean {
  return button.getAttribute("aria-pressed") === "true";
}

test("renders accessible single and multiple choice groups", () => {
  setup();
  expect(screen.getByRole("group", { name: "Current status" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Current concerns" })).toBeTruthy();
  expect(within(screen.getByRole("group", {
    name: "Current status",
  })).getAllByRole("button")).toHaveLength(2);
  expect(within(screen.getByRole("group", {
    name: "Current concerns",
  })).getAllByRole("button")).toHaveLength(2);
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
});

test("unanswered fields remain unanswered without automatic changes", () => {
  const { onFieldChange } = setup();
  expect(screen.getAllByRole("button").every(
    button => button.getAttribute("aria-pressed") === "false",
  )).toBe(true);
  expect(onFieldChange).not.toHaveBeenCalled();
});

test("single choice reports only the selected field and value", () => {
  const { onFieldChange } = setup({ status: "active" });
  expect(isSelected(control("Active"))).toBe(true);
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
    expect(isSelected(control("Active"))).toBe(true);
    expect(isSelected(control("First concern"))).toBe(true);
    for (const button of screen.getAllByRole("button")) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button);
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

test("separate renderer instances have independent selection callbacks", () => {
  const firstChange = jest.fn();
  const secondChange = jest.fn();

  const props = {
    sections,
    values: {},
    translate: (key: string) => key,
  };

  render(
    <>
      <ProtocolProfileRenderer {...props} onFieldChange={firstChange} />
      <ProtocolProfileRenderer {...props} onFieldChange={secondChange} />
    </>,
  );

  const groups = screen.getAllByRole("group", {
    name: "Current status",
  });

  fireEvent.click(within(groups[0]).getByRole("button", {
    name: "Active",
  }));

  expect(firstChange).toHaveBeenCalledWith("status", "active");
  expect(secondChange).not.toHaveBeenCalled();

  fireEvent.click(within(groups[1]).getByRole("button", {
    name: "Unknown",
  }));

  expect(secondChange).toHaveBeenCalledWith("status", "unknown");
  expect(firstChange).toHaveBeenCalledTimes(1);
});

test("assessment pills do not submit surrounding forms", () => {
  const onSubmit = jest.fn(event => event.preventDefault());

  render(
    <form onSubmit={onSubmit}>
      <ProtocolProfileRenderer
        sections={sections}
        values={{}}
        translate={key => key}
        onFieldChange={jest.fn()}
      />
    </form>,
  );

  for (const button of screen.getAllByRole("button")) {
    expect(button.getAttribute("type")).toBe("button");
    fireEvent.click(button);
  }

  expect(onSubmit).not.toHaveBeenCalled();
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
  expect(isSelected(control("Active"))).toBe(false);
  expect(isSelected(control("Unknown"))).toBe(true);
  expect(isSelected(control("Second concern"))).toBe(true);
  expect(onFieldChange).not.toHaveBeenCalled();
});
