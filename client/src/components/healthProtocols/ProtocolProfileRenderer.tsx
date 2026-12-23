import { useId } from "react";
import { PillButton } from "@/components/ui/pill-button";
import type {
  ProtocolProfileRendererProps,
} from "./protocolProfileTypes";

function ProfileOption({
  label,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center justify-center">
      <PillButton
        type="button"
        active={selected}
        aria-pressed={selected}
        disabled={disabled}
        debounceMs={0}
        onClick={onClick}
        className="max-w-full !whitespace-normal break-words px-3 text-center leading-tight disabled:opacity-70"
      >
        {label}
      </PillButton>
    </div>
  );
}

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

                <div className="grid grid-cols-2 gap-x-2 gap-y-2">
                  {field.options.map((option) => {
                    const selected = field.kind === "single"
                      ? current === option.value
                      : Array.isArray(current) &&
                        current.includes(option.value);

                    return (
                      <ProfileOption
                        key={option.value}
                        label={translate(option.labelKey)}
                        selected={selected}
                        disabled={blocked}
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
                      />
                    );
                  })}
                  {field.kind === "multiple" && field.emptySelectionLabelKey && (
                    <ProfileOption
                      label={translate(field.emptySelectionLabelKey)}
                      selected={Array.isArray(current) && current.length === 0}
                      disabled={blocked}
                      onClick={() => {
                        if (!blocked) onFieldChange(field.id, []);
                      }}
                    />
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
