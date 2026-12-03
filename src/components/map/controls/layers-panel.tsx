// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useState } from "react";
import {
  Button as AriaButton,
  Checkbox,
  Dialog,
  DialogTrigger,
  Input,
  Label,
  OverlayArrow,
  Popover,
  RadioGroup,
  Switch,
  Text,
  TextField,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Cross2Icon, PlusIcon } from "@radix-ui/react-icons";
import { Button } from "../../input/button";
import { RadioButton } from "../../input/radio-button";
import { FIELD_LABEL, SECTION_LABEL } from "../../ui-classes";
import {
  type CustomBasemap,
  describeCustomBasemapUrlError,
  parseCustomBasemapUrl,
} from "../layers/custom-basemap";
import { BASEMAPS, type BasemapId } from "../layers/registry";

interface LayersPanelProps {
  basemap: BasemapId;
  customBasemaps: ReadonlyArray<CustomBasemap>;
  /** True when the loaded file contains IfcSpace entities. */
  hasSpaces: boolean;
  showSpaces: boolean;
  /** True when the model is placed (axes + placement marker exist). */
  hasPlacement?: boolean;
  /** IfcSite placement axes (X, Y, Grid North) + placement marker. */
  showPlacement?: boolean;
  /** When on, the 3D layer clears the depth buffer before rendering so the
   *  terrain mesh doesn't occlude IFC geometry that sits below ground
   *  (basements, pilings). Only applicable in 3D view. */
  xray: boolean;
  /** Grey 3D blocks of buildings around the model (Overture Maps, 3D only). */
  buildings: boolean;
  /** 3D trees from the Meta & WRI canopy height map (3D only). */
  trees: boolean;
  /** SLA land lot outlines + numbers (2D and 3D, from zoom 16). */
  lots: boolean;
  /** Whether the map is currently in 3D view. Drives the x-ray toggle's
   *  enabled state — it has no effect in 2D. */
  isThreeD: boolean;
  onShowSpacesChange: (next: boolean) => void;
  onShowPlacementChange?: (next: boolean) => void;
  onXrayChange: (next: boolean) => void;
  onBuildingsChange: (next: boolean) => void;
  onTreesChange: (next: boolean) => void;
  onLotsChange: (next: boolean) => void;
  onBasemapChange: (id: BasemapId) => void;
  onAddCustomBasemap: (b: CustomBasemap) => void;
  onRemoveCustomBasemap: (id: string) => void;
}

// Layout-only classes; focus/disabled/cursor live in the shared RadioButton
// and are mirrored here on the Checkbox row so both rows look the same.
const ROW = "flex items-center gap-1.5 py-0.5";
const CHECKBOX_ROW =
  "group flex cursor-pointer items-center gap-1.5 py-0.5 outline-none data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-disabled:cursor-not-allowed data-disabled:opacity-50";

function CheckboxIndicator() {
  return (
    <span className="flex size-3 items-center justify-center rounded-sm border border-slate-400 dark:border-slate-500 transition-colors duration-150 group-data-selected:border-accent-700 group-data-selected:bg-accent-700">
      <svg
        viewBox="0 0 10 10"
        aria-hidden="true"
        className="block size-2.5 text-white opacity-0 transition-opacity duration-150 group-data-selected:opacity-100"
      >
        <path
          d="M2 5.2 L4.2 7.4 L8 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

interface LayerSwitchProps {
  label: string;
  hint: string;
  isSelected: boolean;
  onChange: (next: boolean) => void;
}

/** A switch that only applies in 3D view (disabled in 2D). */
function ThreeDSwitch({
  isThreeD,
  ...props
}: LayerSwitchProps & { isThreeD: boolean }) {
  return (
    <LayerSwitch
      {...props}
      disabledHint={isThreeD ? null : "Only applies in 3D view."}
    />
  );
}

/** A layer on/off switch; `disabledHint` disables it and becomes the hint. */
function LayerSwitch({
  label,
  hint,
  isSelected,
  onChange,
  disabledHint = null,
}: LayerSwitchProps & { disabledHint?: string | null }) {
  return (
    <Switch
      isSelected={isSelected}
      onChange={onChange}
      isDisabled={disabledHint !== null}
      className="group flex cursor-pointer items-center justify-between gap-2 py-0.5 outline-none data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-disabled:cursor-not-allowed data-disabled:opacity-50"
    >
      <span title={disabledHint ?? hint}>{label}</span>
      <span className="flex h-3.5 w-6 items-center rounded-full bg-slate-300 dark:bg-slate-600 px-0.5 transition-colors group-data-selected:bg-accent-700">
        <span className="size-2.5 rounded-full bg-white dark:bg-slate-900 transition-transform group-data-selected:translate-x-2.5 dark:group-data-selected:bg-white" />
      </span>
    </Switch>
  );
}

/**
 * Rendered into the map via `PortalControl`. Built-in basemaps
 * come from the layer registry; custom basemaps are user-added at runtime
 * and live alongside them in the same RadioGroup.
 */
export function LayersPanel({
  basemap,
  customBasemaps,
  hasSpaces,
  showSpaces,
  hasPlacement = false,
  showPlacement = true,
  xray,
  buildings,
  trees,
  lots,
  isThreeD,
  onShowSpacesChange,
  onShowPlacementChange,
  onXrayChange,
  onBuildingsChange,
  onTreesChange,
  onLotsChange,
  onBasemapChange,
  onAddCustomBasemap,
  onRemoveCustomBasemap,
}: LayersPanelProps) {
  return (
    <div className="min-w-35 space-y-1.5 rounded-md bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100 shadow-[0_0_0_2px_rgba(0,0,0,0.1)] dark:shadow-[0_0_0_2px_rgba(255,255,255,0.12)]">
      <RadioGroup
        value={basemap}
        onChange={onBasemapChange}
        className="flex flex-col"
      >
        <div className="flex items-center justify-between gap-2">
          <Label className={SECTION_LABEL}>Basemap</Label>
          <AddCustomBasemapButton
            existingIds={[
              ...BASEMAPS.map((b) => b.id),
              ...customBasemaps.map((b) => b.id),
            ]}
            onAdd={onAddCustomBasemap}
          />
        </div>
        {BASEMAPS.map((b) => (
          <RadioButton key={b.id} value={b.id} className={ROW}>
            {b.label}
          </RadioButton>
        ))}
        {customBasemaps.map((b) => (
          <div key={b.id} className="flex items-center gap-1.5">
            <RadioButton value={b.id} className={`${ROW} flex-1 min-w-0`}>
              <span className="truncate" title={b.url}>
                {b.label}
              </span>
            </RadioButton>
            <AriaButton
              aria-label={`Remove ${b.label}`}
              onPress={() => {
                onRemoveCustomBasemap(b.id);
              }}
              className="flex cursor-pointer items-center rounded-md px-1 text-slate-400 dark:text-slate-500 outline-none transition-colors duration-150 hover:text-slate-700 dark:hover:text-slate-300 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400"
            >
              <Cross2Icon aria-hidden="true" className="size-3" />
            </AriaButton>
          </div>
        ))}
      </RadioGroup>
      <ThreeDSwitch
        label="X-ray"
        hint="Show IFC geometry below ground (basements, pilings) through the terrain mesh."
        isSelected={xray}
        onChange={onXrayChange}
        isThreeD={isThreeD}
      />
      <ThreeDSwitch
        label="Buildings"
        hint="Grey blocks of buildings around the model (Overture Maps)."
        isSelected={buildings}
        onChange={onBuildingsChange}
        isThreeD={isThreeD}
      />
      <ThreeDSwitch
        label="Trees"
        hint="Trees from Meta & WRI canopy height (2014–2019 imagery)."
        isSelected={trees}
        onChange={onTreesChange}
        isThreeD={isThreeD}
      />
      <LayerSwitch
        label="Lots"
        hint="Land lot outlines and numbers (SLA), from zoom 16."
        isSelected={lots}
        onChange={onLotsChange}
      />
      {(hasSpaces || hasPlacement) && (
        <div className="flex flex-col pt-1">
          <span className={SECTION_LABEL}>IFC content</span>
          {hasSpaces && (
            <Checkbox
              isSelected={showSpaces}
              onChange={onShowSpacesChange}
              className={CHECKBOX_ROW}
            >
              <CheckboxIndicator />
              <span>Spaces</span>
            </Checkbox>
          )}
          {hasPlacement && (
            <Checkbox
              isSelected={showPlacement}
              onChange={onShowPlacementChange}
              className={CHECKBOX_ROW}
            >
              <CheckboxIndicator />
              <span>Site placement</span>
            </Checkbox>
          )}
        </div>
      )}
    </div>
  );
}

interface AddCustomBasemapButtonProps {
  existingIds: ReadonlyArray<string>;
  onAdd: (b: CustomBasemap) => void;
}

function AddCustomBasemapButton({
  existingIds,
  onAdd,
}: AddCustomBasemapButtonProps) {
  return (
    <DialogTrigger>
      <TooltipTrigger delay={300}>
        <AriaButton
          aria-label="Add custom basemap"
          className="flex size-5 cursor-pointer items-center justify-center rounded-md text-slate-500 dark:text-slate-400 outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 aria-expanded:bg-slate-200 dark:aria-expanded:bg-slate-700 aria-expanded:text-slate-900 dark:aria-expanded:text-slate-100 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400"
        >
          <PlusIcon />
        </AriaButton>
        <Tooltip
          placement="top"
          className="max-w-xs rounded-md bg-slate-900 dark:bg-slate-700 px-2 py-1 text-xs text-white shadow-md motion-tooltip"
        >
          <OverlayArrow>
            <svg width={8} height={8} viewBox="0 0 8 8" className="fill-slate-900 dark:fill-slate-700">
              <path d="M0 0 L4 4 L8 0" />
            </svg>
          </OverlayArrow>
          Add a custom basemap
        </Tooltip>
      </TooltipTrigger>
      <Popover
        placement="bottom end"
        className="motion-popover w-72 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-md outline-none"
      >
        <OverlayArrow>
          <svg
            width={12}
            height={8}
            viewBox="0 0 12 8"
            className="fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700"
          >
            <path d="M0 8 L6 0 L12 8" />
          </svg>
        </OverlayArrow>
        <Dialog className="outline-none">
          {({ close }) => (
            <AddCustomBasemapForm
              existingIds={existingIds}
              onAdd={(b) => {
                onAdd(b);
                close();
              }}
              onCancel={close}
            />
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

interface AddCustomBasemapFormProps {
  existingIds: ReadonlyArray<string>;
  onAdd: (b: CustomBasemap) => void;
  onCancel: () => void;
}

function AddCustomBasemapForm({
  existingIds,
  onAdd,
  onCancel,
}: AddCustomBasemapFormProps) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  // `null` while the user hasn't tried to submit yet — keeps the fields neutral
  // until they actually commit, instead of nagging on every keystroke.
  const [submittedNameError, setSubmittedNameError] = useState<string | null>(
    null,
  );
  const [submittedUrlError, setSubmittedUrlError] = useState<string | null>(
    null,
  );

  const trimmedName = name.trim();
  const liveUrlResult =
    url.trim().length === 0 ? null : parseCustomBasemapUrl(url);
  const liveUrlError =
    submittedUrlError ??
    (liveUrlResult?.isErr()
      ? describeCustomBasemapUrlError(liveUrlResult.error)
      : null);
  const nameError = submittedNameError;

  function handleSubmit() {
    const urlResult = parseCustomBasemapUrl(url);
    const nameInvalid = trimmedName.length === 0;
    if (nameInvalid) {
      setSubmittedNameError("Enter a name.");
    }
    if (urlResult.isErr()) {
      setSubmittedUrlError(describeCustomBasemapUrlError(urlResult.error));
    }
    if (nameInvalid || urlResult.isErr()) {
      return;
    }
    onAdd({
      id: makeUniqueId(existingIds),
      label: trimmedName,
      url: urlResult.value,
    });
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <TextField
        value={name}
        onChange={(value) => {
          setName(value);
          if (submittedNameError !== null) {
            setSubmittedNameError(null);
          }
        }}
        isInvalid={nameError !== null}
      >
        <Label className={FIELD_LABEL}>Name</Label>
        <Input
          autoFocus
          placeholder="e.g. My survey tiles"
          className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-xs outline-none focus:border-accent-600 dark:focus:border-accent-400 focus:ring-1 focus:ring-accent-600 dark:focus:ring-accent-400 data-invalid:border-red-600 dark:data-invalid:border-red-400"
        />
        <Text
          slot="description"
          className={
            nameError === null
              ? "mt-1 block text-[11px] text-slate-500 dark:text-slate-400"
              : "mt-1 block text-[11px] text-red-700 dark:text-red-300"
          }
        >
          {nameError ?? "Shown in the basemap list."}
        </Text>
      </TextField>

      <TextField
        type="url"
        value={url}
        onChange={(value) => {
          setUrl(value);
          if (submittedUrlError !== null) {
            setSubmittedUrlError(null);
          }
        }}
        isInvalid={liveUrlError !== null}
      >
        <Label className={FIELD_LABEL}>
          XYZ tile URL
        </Label>
        <Input
          placeholder="https://…/{z}/{x}/{y}.png"
          className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-xs outline-none focus:border-accent-600 dark:focus:border-accent-400 focus:ring-1 focus:ring-accent-600 dark:focus:ring-accent-400 data-invalid:border-red-600 dark:data-invalid:border-red-400"
        />
        <Text
          slot="description"
          className={
            liveUrlError === null
              ? "mt-1 block text-[11px] text-slate-500 dark:text-slate-400"
              : "mt-1 block text-[11px] text-red-700 dark:text-red-300"
          }
        >
          {liveUrlError ?? "Use {z}, {x}, {y} placeholders."}
        </Text>
      </TextField>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onPress={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm">
          Add
        </Button>
      </div>
    </form>
  );
}

function makeUniqueId(existing: ReadonlyArray<string>): string {
  // Stable enough for client-only state — survives reload via localStorage.
  // Doesn't have to be globally unique, just unique within the panel.
  let candidate: string;
  do {
    candidate = `cb-${Math.random().toString(36).slice(2, 8)}`;
  } while (existing.includes(candidate));
  return candidate;
}
