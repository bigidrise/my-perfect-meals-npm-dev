import { useId } from "react";
import { PillButton } from "@/components/ui/pill-button";
import type {
  ProtocolProfileRendererProps,
} from "./protocolProfileTypes";

export function ProtocolProfileRenderer({
  sections,
  values,
  readOnly = false,
  disabled = false,
  translate,
  onFieldChange,
}: ProtocolProfileRendererProps) {
  const instanceId = useId();
  const blocked = readOnly || disabled;

  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section
          key={section.id}
          aria-labelledby={`${instanceId}-${section.id}`}
          className="space-y-3 rounded-lg border border-border p-3"
        >
          <h3
            id={`${instanceId}-${section.id}`}
            className="text-sm font-semibold"
          >
            {translate(section.labelKey)}
          </h3>

          {section.descriptionKey && (
            <p className="text-sm text-muted-foreground">
              {translate(section.descriptionKey)}
            </p>
          )}

          {section.fields.map((field) => {
            const current = values[field.id];

            return (
              <fieldset
                key={field.id}
                disabled={blocked}
                className="min-w-0 space-y-2"
              >
                <legend className="text-sm font-medium">
                  {translate(field.labelKey)}
                </legend>

                {field.descriptionKey && (
                  <p className="text-xs text-muted-foreground">
                    {translate(field.descriptionKey)}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {field.options.map((option) => {
                    const selected = field.kind === "single"
                      ? current === option.value
                      : Array.isArray(current) &&
                        current.includes(option.value);

                    return (
                      <PillButton
                        key={option.value}
                        type="button"
                        active={selected}
                        aria-pressed={selected}
                        disabled={blocked}
                        debounceMs={0}
                        className="w-full !min-h-11 !whitespace-normal break-words px-3 py-2 !text-xs !normal-case !tracking-normal disabled:cursor-default disabled:opacity-70"
                        onClick={() => {
                          if (blocked) return;

                          if (field.kind === "single") {
                            onFieldChange(field.id, option.value);
                            return;
                          }

                          const previous = Array.isArray(current)
                            ? [...current]
                            : [];

                          onFieldChange(
                            field.id,
                            selected
                              ? previous.filter(
                                  (value) => value !== option.value,
                                )
                              : [...previous, option.value],
                          );
                        }}
                      >
                        {translate(option.labelKey)}
                      </PillButton>
                    );
                  })}
                  {field.kind === "multiple" && field.emptySelectionLabelKey && (
                    <PillButton
                      type="button"
                      active={Array.isArray(current) && current.length === 0}
                      aria-pressed={Array.isArray(current) && current.length === 0}
                      disabled={blocked}
                      debounceMs={0}
                      className="w-full !min-h-11 !whitespace-normal break-words px-3 py-2 !text-xs !normal-case !tracking-normal disabled:cursor-default disabled:opacity-70"
                      onClick={() => {
                        if (!blocked) onFieldChange(field.id, []);
                      }}
                    >
                      {translate(field.emptySelectionLabelKey)}
                    </PillButton>
                  )}
                </div>
              </fieldset>
            );
          })}
        </section>
      ))}
    </div>
  );
}
