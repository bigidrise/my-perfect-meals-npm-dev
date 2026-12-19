/** @jest-environment jsdom */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MeasurementInput } from "../../components/macro-targeting/MeasurementInput";

test("rounds presentation without changing the underlying measurement", () => {
  const onChange = jest.fn();
  render(<MeasurementInput type="number" value={72.5747792} onChange={onChange} />);
  const input = screen.getByRole("spinbutton");
  expect(input).toHaveValue(72.6);
  fireEvent.focus(input);
  fireEvent.blur(input);
  expect(onChange).not.toHaveBeenCalled();
});

test("preserves decimal precision during editing", () => {
  const onChange = jest.fn();

  function Harness() {
    const [value, setValue] = React.useState(72.5747792);
    return <MeasurementInput type="number" value={value} onChange={(event) => {
      onChange(event.target.value);
      setValue(Number(event.target.value));
    }} />;
  }

  render(<Harness />);
  const input = screen.getByRole("spinbutton");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "73.125" } });
  expect(input).toHaveValue(73.125);
  expect(onChange).toHaveBeenLastCalledWith("73.125");
  fireEvent.blur(input);
  expect(input).toHaveValue(73.1);
  expect(onChange).toHaveBeenCalledTimes(1);
});

test("allows clearing and re-entering a measurement", () => {
  function Harness() {
    const [value, setValue] = React.useState(96.52);
    return <MeasurementInput type="number" value={value}
      onChange={(event) => setValue(Number(event.target.value))} />;
  }

  render(<Harness />);
  const input = screen.getByRole("spinbutton");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "" } });
  expect(input).toHaveValue(null);
  fireEvent.change(input, { target: { value: "97.25" } });
  expect(input).toHaveValue(97.25);
});
