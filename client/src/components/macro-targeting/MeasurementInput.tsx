import React from "react";
import { Input } from "@/components/ui/input";

// Format measurement inputs without modifying stored precision.
const displayMeasurement = (value: number): number | "" =>
  value ? Number(value.toFixed(1)) : "";

// Keep the user's exact typed draft while editing.
// Round presentation only when the field is not being edited.
export function MeasurementInput({
  value,
  onChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value"> & {
  value: number;
}) {
  const [draft, setDraft] = React.useState<string | null>(null);

  return (
    <Input
      {...props}
      step="any"
      value={draft ?? displayMeasurement(value)}
      onFocus={(event) => {
        setDraft(String(displayMeasurement(value)));
        props.onFocus?.(event);
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange?.(event);
      }}
      onBlur={(event) => {
        setDraft(null);
        props.onBlur?.(event);
      }}
    />
  );
}
