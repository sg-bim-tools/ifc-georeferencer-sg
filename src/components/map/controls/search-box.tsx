// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import maplibregl, { type Map as MlMap } from "maplibre-gl";
import {
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  ComboBox,
  ComboBoxStateContext,
  Group,
  Input,
  ListBox,
  ListBoxItem,
  Popover,
  type Key,
} from "react-aria-components";
import { z } from "zod";
import { emitLog } from "../../../lib/log";
import type { SearchProvider } from "../../../lib/onemap";
import type { PlaceSuggestion } from "../../../lib/place-search";
import { useStickyState } from "../../../lib/use-sticky-state";
import { ACCENT_COLOR } from "../style";
import { OneMapTokenButton } from "./onemap-token-button";
import { usePlaceSearch } from "./use-search";

/** localStorage key for the user's OneMap token (this browser only). */
const ONEMAP_TOKEN_KEY = "ifcgref:onemap-token:v1";

interface SearchBoxProps {
  mapRef: RefObject<MlMap | null>;
}

/**
 * Address / place search rendered into the map via `PortalControl`.
 * OneMap (SLA) when the user has pasted a OneMap token, otherwise
 * Nominatim (OpenStreetMap) limited to Singapore. The selected place gets
 * a teal marker and the camera flies to it; the badge inside the input
 * shows which provider answered.
 */
export function SearchBox({ mapRef }: SearchBoxProps) {
  const [token, setToken] = useStickyState<string>(ONEMAP_TOKEN_KEY, "", {
    schema: z.string(),
  });
  const [query, setQuery] = useState("");
  const {
    suggestions,
    loading,
    provider,
    awaitingSubmit,
    tokenRejected,
    submit,
    submitAnswers,
  } = usePlaceSearch(query, token);
  const markerRef = useRef<maplibregl.Marker | null>(null);

  function handleSelect(key: Key | null) {
    if (key === null) {
      return;
    }
    const place = suggestions.find((s) => s.id === String(key));
    const map = mapRef.current;
    if (!place || !map) {
      return;
    }
    setQuery(place.label);
    placeMarker(map, markerRef, place.longitude, place.latitude);
    flyTo(map, place.longitude, place.latitude);
    emitLog({ message: `Flew to "${place.label}"` });
  }

  return (
    <div className="min-w-65 rounded-md bg-white dark:bg-slate-900 px-2 py-1.5 shadow-[0_0_0_2px_rgba(0,0,0,0.1)] dark:shadow-[0_0_0_2px_rgba(255,255,255,0.12)]">
      {tokenRejected && (
        <p role="alert" className="motion-fade-in mb-1 text-[11px] text-amber-700 dark:text-amber-300">
          OneMap token expired or invalid. Paste a new one.
        </p>
      )}
      <div className="flex items-center gap-1">
        <ComboBox
          items={suggestions}
          inputValue={query}
          onInputChange={setQuery}
          // Not `onChange`: it skips a pick whose key equals the previous
          // pick, so the map would not fly. `onSelectionChange` fires on
          // every pick (react-stately useComboBoxState).
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          onSelectionChange={handleSelect}
          allowsCustomValue
          // The list only opens on a keystroke, before OneMap has answered:
          // without this, search-as-you-type never showed its hits.
          allowsEmptyCollection={provider === "onemap"}
          menuTrigger="input"
          aria-label="Search address, place, or postcode"
          className="min-w-0 flex-1"
        >
          <Group className="relative flex items-center rounded-md border border-slate-300 dark:border-slate-600 focus-within:border-accent-600 dark:focus-within:border-accent-400 focus-within:ring-1 focus-within:ring-accent-600 dark:focus-within:ring-accent-400">
            <Input
              type="search"
              placeholder={
                provider === "onemap"
                  ? "Search address, place, or postcode…"
                  : "Search, then press Enter"
              }
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(event) => {
                // Enter with no highlighted suggestion = explicit search.
                // (Enter on a highlighted one selects it instead.)
                const highlighted = event.currentTarget.getAttribute(
                  "aria-activedescendant",
                );
                // Skip held-down repeats and the Enter that confirms IME
                // composition (one search per deliberate Enter).
                if (
                  event.key === "Enter" &&
                  !highlighted &&
                  !event.repeat &&
                  !event.nativeEvent.isComposing
                ) {
                  submit();
                }
              }}
              className="w-full min-w-0 rounded-md bg-transparent py-1 pr-14 pl-2 text-xs text-slate-900 dark:text-slate-100 outline-none"
            />
            <ProviderBadge provider={provider} loading={loading} />
          </Group>
          <Popover className="motion-popover w-(--trigger-width) rounded-md bg-white dark:bg-slate-900 shadow-lg">
            <ListBox<PlaceSuggestion>
              className="max-h-64 overflow-auto text-xs text-slate-900 dark:text-slate-100 outline-none"
              renderEmptyState={() => (
                <div className="px-2.5 py-1.5 text-slate-400 dark:text-slate-500">
                  {emptyStateMessage(query, loading, awaitingSubmit)}
                </div>
              )}
            >
              {(item) => (
                <ListBoxItem
                  id={item.id}
                  textValue={item.label}
                  className="cursor-pointer border-b border-slate-100 dark:border-slate-800 px-2.5 py-1.5 outline-none data-focused:bg-slate-100 dark:data-focused:bg-slate-800 data-selected:bg-accent-50 dark:data-selected:bg-accent-950/40"
                >
                  {item.label}
                </ListBoxItem>
              )}
            </ListBox>
          </Popover>
          <OpenOnSubmitAnswer answers={submitAnswers} />
        </ComboBox>
        <OneMapTokenButton token={token} onChange={setToken} />
      </div>
    </div>
  );
}

function emptyStateMessage(
  query: string,
  loading: boolean,
  awaitingSubmit: boolean,
): string {
  if (query.trim().length < 2) {
    return "Type to search…";
  }
  if (loading) {
    return "Searching…";
  }
  return awaitingSubmit ? "Press Enter to search." : "No matches.";
}

/**
 * Enter commits the combobox, which closes its list; reopen it when the
 * submitted search answers so the results (or "No matches.") show.
 */
function OpenOnSubmitAnswer({ answers }: { answers: number }) {
  const state = use(ComboBoxStateContext);
  const openList = useEffectEvent(() => {
    state?.open(null, "manual");
  });
  useEffect(() => {
    if (answers > 0) {
      openList();
    }
  }, [answers]);
  return null;
}

interface ProviderBadgeProps {
  provider: SearchProvider;
  loading: boolean;
}

function ProviderBadge({ provider, loading }: ProviderBadgeProps) {
  const label = provider === "onemap" ? "OneMap" : "OSM";
  const tooltip =
    provider === "onemap"
      ? "Searching via OneMap"
      : "Searching Singapore via OpenStreetMap";
  return (
    <span
      aria-live="polite"
      title={tooltip}
      className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-slate-500 dark:text-slate-400 uppercase"
    >
      {loading ? "…" : label}
    </span>
  );
}

function placeMarker(
  map: MlMap,
  markerRef: RefObject<maplibregl.Marker | null>,
  longitude: number,
  latitude: number,
): void {
  if (markerRef.current) {
    markerRef.current.setLngLat([longitude, latitude]);
    return;
  }
  markerRef.current = new maplibregl.Marker({ color: ACCENT_COLOR })
    .setLngLat([longitude, latitude])
    .addTo(map);
}

function flyTo(map: MlMap, longitude: number, latitude: number): void {
  map.flyTo({
    center: [longitude, latitude],
    zoom: Math.max(map.getZoom(), 14),
    // Cap duration — flyTo otherwise scales with zoom delta, which
    // made jumps from far out to street-level drag on.
    duration: 1400,
    curve: 1.2,
  });
}
