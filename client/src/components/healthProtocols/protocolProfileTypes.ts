/**
 * Presentation-only contract for reusable health protocol profiles.
 * Rendering or editing a field does not authorize clinical guidance.
 */

export interface ProtocolProfileOption {
  readonly value: string;
  readonly labelKey: string;
}

interface ProtocolProfileFieldBase {
  readonly id: string;
  readonly labelKey: string;
  readonly descriptionKey?: string;
  readonly options: readonly ProtocolProfileOption[];
}

export type ProtocolProfileField =
  | (ProtocolProfileFieldBase & {
      readonly kind: "single";
    })
  | (ProtocolProfileFieldBase & {
      readonly kind: "multiple";
      readonly emptySelectionLabelKey?: string;
    });

export interface ProtocolProfileSectionDefinition {
  readonly id: string;
  readonly labelKey: string;
  readonly descriptionKey?: string;
  readonly fields: readonly ProtocolProfileField[];
}

export type ProtocolProfileFieldValue =
  | string
  | readonly string[]
  | undefined;

export type ProtocolProfileValues = Readonly<
  Record<string, ProtocolProfileFieldValue>
>;

export interface ProtocolProfileRendererProps {
  readonly sections: readonly ProtocolProfileSectionDefinition[];
  readonly values: ProtocolProfileValues;
  readonly readOnly?: boolean;
  readonly disabled?: boolean;
  readonly translate: (key: string) => string;
  readonly onFieldChange: (
    fieldId: string,
    value: ProtocolProfileFieldValue,
  ) => void;
}
