import { useId } from "react";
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
            const fieldId = `${instanceId}-${section.id}-${field.id}`;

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
                      <label
                        key={option.value}
                        className={`flex min-h-11 items-center gap-2 rounded-md border p-2 text-sm ${
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border"
                        } ${
                          blocked
                            ? "cursor-default"
                            : "cursor-pointer"
                        }`}
                      >
                        <input
                          type={field.kind === "single" ? "radio" : "checkbox"}
                          name={fieldId}
                          value={option.value}
                          checked={selected}
                          disabled={blocked}
                          className="h-4 w-4 shrink-0 accent-primary"
                          onChange={() => {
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
                        />
                        <span className="min-w-0 break-words">
                          {translate(option.labelKey)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </section>
      ))}
    </div>
  );
}
