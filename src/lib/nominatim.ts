// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { z } from "zod";
import { ResultAsync, errAsync, okAsync } from "neverthrow";

/**
 * Nominatim — OpenStreetMap's geocoder. Free, public, CORS-friendly.
 * Docs: https://nominatim.org/release-docs/develop/api/Search/
 *
 * Limited to Singapore (`countrycodes=sg`). /search returns coordinates
 * inline, so a picked suggestion needs no second lookup.
 */

const SEARCH_URL = "https://nominatim.openstreetmap.org/search";

export type NominatimError =
  | { kind: "fetch-failed"; cause: unknown }
  | { kind: "parse-failed"; cause: unknown }
  | { kind: "aborted" };

const SearchItemSchema = z.object({
  place_id: z.number(),
  display_name: z.string(),
  lat: z.string(),
  lon: z.string(),
});

const SearchResponseSchema = z.array(SearchItemSchema);

export interface NominatimSuggestion {
  id: string;
  label: string;
  longitude: number;
  latitude: number;
}

export function suggest(
  query: string,
  signal?: AbortSignal,
): ResultAsync<Array<NominatimSuggestion>, NominatimError> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "8");
  url.searchParams.set("addressdetails", "0");
  url.searchParams.set("countrycodes", "sg");

  return fetchJson(url, signal).andThen((raw) => {
    const parsed = SearchResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return errAsync<Array<NominatimSuggestion>, NominatimError>({
        kind: "parse-failed",
        cause: parsed.error,
      });
    }
    const suggestions: Array<NominatimSuggestion> = [];
    for (const item of parsed.data) {
      const longitude = Number.parseFloat(item.lon);
      const latitude = Number.parseFloat(item.lat);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
        continue;
      }
      suggestions.push({
        id: String(item.place_id),
        label: item.display_name,
        longitude,
        latitude,
      });
    }
    return okAsync<Array<NominatimSuggestion>, NominatimError>(suggestions);
  });
}

function fetchJson(
  url: URL,
  signal?: AbortSignal,
): ResultAsync<unknown, NominatimError> {
  return ResultAsync.fromPromise(
    fetch(url, { signal, headers: { Accept: "application/json" } }).then(
      (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.json() as Promise<unknown>;
      },
    ),
    (cause): NominatimError => {
      if (cause instanceof DOMException && cause.name === "AbortError") {
        return { kind: "aborted" };
      }
      return { kind: "fetch-failed", cause };
    },
  );
}
