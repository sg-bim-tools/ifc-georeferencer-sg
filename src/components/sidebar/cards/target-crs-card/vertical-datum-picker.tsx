// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useMemo, useState, type KeyboardEvent } from "react";
import { FIELD_LABEL } from "../../../ui-classes";
import {
  Button,
  ComboBox,
  Group,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListLayout,
  Popover,
  Text,
  Virtualizer,
  type Key,
} from "react-aria-components";

import { useManifestSnapshot } from "#lib/use-crs-manifest";
import {
  filterVerticalDatumOptions,
  type VerticalDatumOption,
} from "#modules/crs";
import { TriangleDownIcon } from "@radix-ui/react-icons";

interface VerticalDatumPickerProps {
  /** The active datum. The input follows it when it changes from outside. */
  value: string | null;
  /** Fires when the user commits a value (Enter / blur / dropdown select).
   * Empty/whitespace-only input becomes null. */
  onCommit: (value: string | null) => void;
  /** Show the "pick a vertical datum" nag while the field is empty. Off
   * for SVY21 (3414). */
  showMissingHint: boolean;
}

/**
 * Sibling field for the projected-only path: the user picks a vertical
 * datum that gets written into IfcProjectedCRS.VerticalDatum. Spec says
 * this is required for spec-compliant 3D georef when the horizontal Name
 * doesn't already encode it (i.e. non-compound). The card hides this
 * picker entirely when the horizontal choice is compound or unresolved.
 *
 * Writes whatever string the user commits — picked option resolves to
 * `EPSG:<code>` (the spec-recommended form), freetext is preserved
 * verbatim to support legacy short labels like "NAP" or "DHHN2016".
 * Empty input means "leave VerticalDatum unset".
 */
export function VerticalDatumPicker({
  value,
  onCommit,
  showMissingHint,
}: VerticalDatumPickerProps) {
  const allOptions = useManifestSnapshot().vertical;
  const [input, setInput] = useState(value ?? "");
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setInput(value ?? "");
  }

  const items = useMemo(
    () => filterVerticalDatumOptions(input, allOptions),
    [input, allOptions],
  );

  function commitValue(next: string) {
    const trimmed = next.trim();
    onCommit(trimmed.length === 0 ? null : trimmed);
  }

  function handleSelect(key: Key | null) {
    if (key === null) {
      return;
    }
    const code = Number(key);
    const option = allOptions.find((o) => o.code === code);
    if (!option) {
      return;
    }
    const epsgValue = `EPSG:${option.code}`;
    setInput(epsgValue);
    onCommit(epsgValue);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      // A highlighted suggestion is picked by the ComboBox itself.
      if (event.currentTarget.getAttribute("aria-activedescendant")) {
        return;
      }
      commitValue(input);
    }
  }

  const isMissing =
    showMissingHint &&
    (value === null || value.trim().length === 0);

  return (
    <div className="mt-3 flex flex-col gap-1">
      <ComboBox
        inputValue={input}
        onInputChange={setInput}
        onChange={handleSelect}
        allowsCustomValue
        menuTrigger="input"
        // We filter externally (filterVerticalDatumOptions: name + code +
        // area-of-use). Without this, RA's default filter compares the typed
        // input against each item's `textValue` (which is `EPSG:<code>`), so
        // typing "NAP" would hide every item.
        defaultFilter={() => true}
        className="flex flex-col gap-1"
      >
        <Label className={FIELD_LABEL}>
          Vertical datum (required for 3D)
        </Label>

        {isMissing && (
          <Text className="text-[11px] text-amber-700 dark:text-amber-300" slot="description">
            Horizontal CRS alone is ambiguous in 3D contexts. Pick a vertical
            datum.
          </Text>
        )}

        <Group className="flex items-center rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 transition-[border-color] duration-150 focus-within:border-accent-600 dark:focus-within:border-accent-400 focus-within:ring-1 focus-within:ring-accent-600 dark:focus-within:ring-accent-400">
          <Input
            placeholder="e.g. EPSG:6916"
            className="w-full min-w-0 bg-transparent px-2 py-1 font-mono text-sm outline-none"
            onBlur={() => {
              commitValue(input);
            }}
            onKeyDown={handleKeyDown}
          />

          <Button
            aria-label="Show vertical datum suggestions"
            className="border-l border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-500 dark:text-slate-400 outline-none transition-[background-color,color] duration-100 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-300 focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800 data-focus-visible:ring-2 data-focus-visible:ring-inset data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400"
          >
            <TriangleDownIcon />
          </Button>
        </Group>

        <Popover className="motion-popover w-(--trigger-width) rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-md">
          <Virtualizer layout={ListLayout} layoutOptions={{ rowSize: 52 }}>
            <ListBox<VerticalDatumOption>
              className="block max-h-72 min-h-8 overflow-auto p-0 outline-none"
              items={items}
              renderEmptyState={() => (
                <div className="px-2 py-1.5 text-xs text-slate-400 dark:text-slate-500">
                  {allOptions.length === 0
                    ? "Loading vertical-datum index…"
                    : "No matches."}
                </div>
              )}
            >
              {(item) => (
                <ListBoxItem
                  id={item.code}
                  style={{ height: "100%", minHeight: 0 }}
                  textValue={`EPSG:${item.code}`}
                  className="cursor-pointer px-2 py-1.5 text-xs outline-none data-hovered:bg-slate-100 dark:data-hovered:bg-slate-800 data-focused:bg-slate-100 dark:data-focused:bg-slate-800 data-selected:bg-accent-50 dark:data-selected:bg-accent-950/40 data-selected:text-accent-800 dark:data-selected:text-accent-300"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-slate-900 dark:text-slate-100">
                      EPSG:{item.code}
                    </span>

                    <span className="truncate text-slate-700 dark:text-slate-300">{item.name}</span>
                  </div>

                  <div className="truncate text-slate-500 dark:text-slate-400">
                    {item.areaOfUse ?? " "}
                  </div>
                </ListBoxItem>
              )}
            </ListBox>
          </Virtualizer>
        </Popover>
      </ComboBox>
    </div>
  );
}
