/** @jest-environment jsdom */
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { OncologySymptomSelector, useConsumerOncologySelection } from "../../components/OncologySymptomSelector";

const saved = { enabled: true, symptoms: ["nausea"], emphasis: { highProteinNutrientDensity: false }, source: "self", locked: false };
test("renders existing five symptoms plus exclusive None currently", () => {
  const onChange = jest.fn();
  const { rerender } = render(<OncologySymptomSelector symptoms={[]} onChange={onChange} />);
  expect(screen.getAllByRole("checkbox")).toHaveLength(6);
  expect((screen.getByLabelText("None currently") as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByLabelText("Low appetite"));
  expect(onChange).toHaveBeenLastCalledWith(["low_appetite"]);
  rerender(<OncologySymptomSelector symptoms={["low_appetite", "nausea"]} onChange={onChange} />);
  expect((screen.getByLabelText("None currently") as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByLabelText("None currently"));
  expect(onChange).toHaveBeenLastCalledWith([]);
});
test("physician controls stay read-only", () => {
  render(<OncologySymptomSelector symptoms={["nausea"]} readOnly onChange={jest.fn()} />);
  expect(screen.getAllByRole("checkbox").every(input => (input as HTMLInputElement).disabled)).toBe(true);
});
test("self selection edits and central refresh restores the authoritative response", () => {
  const { result, rerender } = renderHook(({ context }) => useConsumerOncologySelection(context, "user-1"), { initialProps: { context: saved } });
  expect(result.current.symptoms).toEqual(["nausea"]);
  act(() => result.current.setSymptoms(["nausea", "low_appetite"]));
  expect(result.current.changed).toBe(true);
  expect(result.current.payload()).toEqual({
    symptoms: ["low_appetite", "nausea"],
    patientReported: {
      reportedSymptoms: ["low_appetite", "nausea"],
    },
  });
  rerender({ context: { ...saved, symptoms: ["nausea", "low_appetite"] } });
  expect(result.current.changed).toBe(false);
  rerender({ context: { ...saved, enabled: false, symptoms: ["nausea", "low_appetite"] } });
  expect(result.current.symptoms).toEqual(["low_appetite", "nausea"]);
});
test("physician source cannot produce a consumer payload or change answers", () => {
  const { result } = renderHook(() => useConsumerOncologySelection({ ...saved, source: "physician", locked: false }, "user-1"));
  act(() => result.current.setSymptoms([]));
  expect(result.current.symptoms).toEqual(["nausea"]);
  expect(result.current.payload()).toBeUndefined();
});
test("malformed stored state fails closed instead of clearing it", () => {
  const { result } = renderHook(() => useConsumerOncologySelection({ ...saved, symptoms: ["unknown"] }, "user-1"));
  expect(result.current.readOnly).toBe(true);
  expect(() => result.current.payload()).toThrow("could not be verified");
});


test("ordinary account refresh preserves unsaved profile answers", () => {
  const { result, rerender } = renderHook(
    ({ context }) => useConsumerOncologySelection(context, "user-1"),
    { initialProps: { context: saved } },
  );

  act(() => result.current.setProfileField("diseaseStatus", "remission"));
  rerender({ context: { ...saved, symptoms: [...saved.symptoms] } });

  expect(result.current.profile.diseaseStatus).toBe("remission");
  expect(result.current.payload()).toEqual({
    patientReported: { diseaseStatus: "remission" },
  });
});

test("equivalent property and selection ordering preserves drafts", () => {
  const context = {
    ...saved,
    symptoms: ["nausea", "low_appetite"],
  };

  const { result, rerender } = renderHook(
    ({ context }) => useConsumerOncologySelection(context, "user-1"),
    { initialProps: { context } },
  );

  act(() => result.current.setProfileField("diseaseStatus", "remission"));

  rerender({
    context: {
      locked: false,
      source: "self",
      emphasis: { highProteinNutrientDensity: false },
      symptoms: ["low_appetite", "nausea"],
      enabled: true,
    },
  });

  expect(result.current.profile.diseaseStatus).toBe("remission");
  expect(result.current.changed).toBe(true);
});

test("account switching discards the previous account draft", () => {
  const { result, rerender } = renderHook(
    ({ userId }) => useConsumerOncologySelection(saved, userId),
    { initialProps: { userId: "user-1" } },
  );

  act(() => result.current.setProfileField("diseaseStatus", "remission"));
  rerender({ userId: "user-2" });

  expect(result.current.profile.diseaseStatus).toBeUndefined();
  expect(result.current.changed).toBe(false);
  expect(result.current.payload()).toBeUndefined();

  rerender({ userId: "user-1" });
  expect(result.current.profile.diseaseStatus).toBeUndefined();
});

test("physician ownership changes discard drafts and prevent writes", () => {
  const { result, rerender } = renderHook(
    ({ context }) => useConsumerOncologySelection(context, "user-1"),
    { initialProps: { context: saved } },
  );

  act(() => result.current.setProfileField("diseaseStatus", "remission"));
  rerender({ context: { ...saved, source: "physician", locked: true } });

  expect(result.current.readOnly).toBe(true);
  expect(result.current.profile.diseaseStatus).toBeUndefined();
  expect(result.current.payload()).toBeUndefined();
});

test("reordering identical symptom selections does not create a write", () => {
  const context = {
    ...saved,
    symptoms: ["nausea", "low_appetite"],
  };

  const { result } = renderHook(
    () => useConsumerOncologySelection(context, "user-1"),
  );

  act(() => result.current.setSymptoms(["low_appetite", "nausea"]));

  expect(result.current.changed).toBe(false);
  expect(result.current.payload()).toBeUndefined();
});

test("missing authenticated identity prevents profile edits", () => {
  const { result } = renderHook(
    () => useConsumerOncologySelection(null, undefined),
  );

  act(() => result.current.setProfileField("diseaseStatus", "remission"));

  expect(result.current.readOnly).toBe(true);
  expect(result.current.changed).toBe(false);
  expect(result.current.payload()).toBeUndefined();
});

test("explicit empty symptoms remain distinct from unanswered symptoms", () => {
  const { result } = renderHook(
    () => useConsumerOncologySelection(null, "user-1"),
  );

  expect(result.current.profile.reportedSymptoms).toBeUndefined();

  act(() => result.current.setSymptoms([]));

  expect(result.current.changed).toBe(true);
  expect(result.current.payload()).toEqual({
    symptoms: [],
    patientReported: { reportedSymptoms: [] },
  });
});
