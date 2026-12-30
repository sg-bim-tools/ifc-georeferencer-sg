// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import {
  Button,
  FieldError,
  Group,
  Input,
  Label,
  NumberField as AriaNumberField,
  Text,
} from "react-aria-components";
import { useRef, type ReactNode } from "react";
import { FIELD_LABEL } from "../ui-classes";
import { TriangleDownIcon, TriangleUpIcon } from "@radix-ui/react-icons";

interface NumberFieldProps {
  /** Visible label above the input. Omit for inline/grid usage; pair with ariaLabel. */
  label?: string;
  /** Hidden label for assistive tech when there is no visible `label`. */
  ariaLabel?: string;
  value: number | null;
  onChange: (value: number) => void;
  isDisabled?: boolean;
  /** Step for stepper buttons and keyboard arrows. Defaults to 1. */
  step?: number;
  formatOptions?: Intl.NumberFormatOptions;
  /** Helper text rendered below the field and linked via aria-describedby. */
  description?: ReactNode;
  /** Hide the increment/decrement buttons (default: shown). */
  hideSteppers?: boolean;
  /**
   * Flips `data-invalid` on the field (amber border) and `aria-invalid` on
   * the input. Pair with `errorMessage` to render a `<FieldError>`; or set
   * alone to mark a co-implicated field whose message lives on a sibling.
   */
  isInvalid?: boolean;
  /** Rendered as `<FieldError>` when present — wired to the input via
   * `aria-describedby` so screen readers announce on focus. */
  errorMessage?: ReactNode;
}

const STEP_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown"]);

/**
 * Thin wrapper around react-aria NumberField so cards can declare labelled
 * numeric inputs in one line. If no visible `label` is supplied the field
 * renders input-only (for grid usage); pass `ariaLabel` in that case.
 */
export function NumberField({
  label,
  ariaLabel,
  value,
  onChange,
  isDisabled,
  step,
  formatOptions,
  description,
  hideSteppers,
  isInvalid,
  errorMessage,
}: NumberFieldProps) {
  // Default off so values render as `155000.123` (no comma thousands
  // separators), matching the `.toFixed()` style used elsewhere in the app.
  // Callers can opt back in via `formatOptions={{ useGrouping: true }}`.
  const mergedFormatOptions: Intl.NumberFormatOptions = {
    useGrouping: false,
    ...formatOptions,
  };
  const formatter = new Intl.NumberFormat("en", mergedFormatOptions);

  // react-aria steps to whole multiples of `step` (30381.10 → 30382). Steps
  // here keep the decimals (→ 30382.10): remember that the change comes from
  // an arrow key, the wheel or a stepper, and add the step ourselves.
  const inputRef = useRef<HTMLInputElement>(null);
  const isSteppingRef = useRef(false);
  const hasTypedRef = useRef(false);

  function steppedFrom(snapped: number): number {
    const shown = inputRef.current?.value ?? "";
    // Typed but not yet committed text steps from what it says.
    const base =
      value === null || shown !== formatter.format(value)
        ? Number.parseFloat(shown.replaceAll(/[\s,]/g, ""))
        : value;
    const next = base + Math.sign(snapped - base) * (step ?? 1);
    // 12 digits: drops float noise (0.1 + 0.2), keeps 0.001 mm on E/N.
    return Number.isFinite(next) ? Number(next.toPrecision(12)) : snapped;
  }
  return (
    <AriaNumberField
      value={value ?? undefined}
      onChange={(next) => {
        // Leaving a field re-commits its rounded text. Same text and nothing
        // typed = no edit: keep the exact value. A typed "1" replaces a
        // 0.9999999 that only looks like 1.
        const isSameText =
          value !== null && formatter.format(next) === formatter.format(value);
        const isEdit = hasTypedRef.current || !isSameText;
        hasTypedRef.current = false;
        if (Number.isFinite(next) && isEdit) {
          onChange(isSteppingRef.current ? steppedFrom(next) : next);
        }
      }}
      step={step}
      // The default ("snap") rounds shown and typed values to `step`, so a
      // scale of 0.99961 became 0.9996. An explicit isInvalid keeps
      // react-aria's own step check off.
      commitBehavior="validate"
      isDisabled={isDisabled}
      isInvalid={isInvalid ?? false}
      formatOptions={mergedFormatOptions}
      aria-label={ariaLabel}
      className="flex flex-col gap-0.5"
    >
      {label && <Label className={FIELD_LABEL}>{label}</Label>}

      <div
        className="contents"
        onKeyDownCapture={(event) => {
          isSteppingRef.current = STEP_KEYS.has(event.key);
        }}
        onWheelCapture={() => {
          isSteppingRef.current = true;
        }}
        onPointerDownCapture={(event) => {
          isSteppingRef.current = event.target !== inputRef.current;
        }}
        onClickCapture={(event) => {
          isSteppingRef.current = event.target !== inputRef.current;
        }}
        onFocusCapture={() => {
          hasTypedRef.current = false;
        }}
        onInputCapture={() => {
          isSteppingRef.current = false;
          hasTypedRef.current = true;
        }}
        onBlurCapture={() => {
          isSteppingRef.current = false;
        }}
      >
        <Group className="flex items-center rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 transition-[border-color] duration-150 focus-within:border-accent-600 dark:focus-within:border-accent-400 focus-within:ring-1 focus-within:ring-accent-600 dark:focus-within:ring-accent-400 data-invalid:border-red-600 dark:data-invalid:border-red-400">
          <Input
            ref={inputRef}
            className="w-full min-w-0 bg-transparent px-2 py-1 text-right font-mono text-sm outline-none disabled:text-slate-400 dark:disabled:text-slate-500"
          />

          {!hideSteppers && (
            <div className="flex flex-col border-l border-slate-200 dark:border-slate-700">
              <Stepper slot="increment" label="Increase">
                <TriangleUpIcon />
              </Stepper>

              <Stepper slot="decrement" label="Decrease">
                <TriangleDownIcon />
              </Stepper>
            </div>
          )}
        </Group>
      </div>

      {description ? (
        <Text
          slot="description"
          className="pl-1 text-xs text-slate-500 dark:text-slate-400"
        >
          {description}
        </Text>
      ) : null}
      {errorMessage ? (
        <FieldError className="pl-1 text-xs text-red-700 dark:text-red-300">
          {errorMessage}
        </FieldError>
      ) : null}
    </AriaNumberField>
  );
}

interface StepperProps {
  slot: "increment" | "decrement";
  label: string;
  children: ReactNode;
}

function Stepper({ slot, label, children }: StepperProps) {
  return (
    <Button
      slot={slot}
      aria-label={label}
      className="flex h-3 w-5 items-center justify-center text-[8px] leading-none text-slate-500 dark:text-slate-400 outline-none transition-colors duration-100 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-300 focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800 data-focus-visible:ring-2 data-focus-visible:ring-inset data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 disabled:text-slate-300 dark:disabled:text-slate-600"
    >
      {children}
    </Button>
  );
}
