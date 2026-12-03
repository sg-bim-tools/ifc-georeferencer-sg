import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import * as nominatim from "./nominatim";
import {
  isTokenRejected,
  pickSearchProvider,
  searchOneMap,
  type OneMapError,
  type OneMapHit,
  type SearchProvider,
} from "./onemap";

/**
 * Search for the map's search box: OneMap when the user has a token,
 * otherwise OpenStreetMap (Nominatim, Singapore only).
 *
 * Nominatim usage policy (https://operations.osmfoundation.org/policies/nominatim/,
 * read 2026-12-02) forbids client-side auto-complete, so Nominatim is only
 * queried on an explicit submit (Enter), one request per submit. OneMap is
 * searched as the user types.
 */

export interface PlaceSuggestion {
  id: string;
  label: string;
  longitude: number;
  latitude: number;
}

export interface PlaceSearchResult {
  /** The provider that produced `suggestions`. */
  provider: SearchProvider;
  suggestions: Array<PlaceSuggestion>;
  /** OneMap refused the token (401/403). */
  tokenRejected: boolean;
}

export type PlaceSearchError = OneMapError | nominatim.NominatimError;

export type SearchTrigger = "type" | "submit";

/**
 * Decide whether a search may go out, and start it. Returns null when no
 * request is allowed: typing without a usable OneMap token (no token, or
 * the token OneMap already rejected).
 */
export function searchFor(
  trigger: SearchTrigger,
  query: string,
  token: string,
  rejectedToken: string | null,
  signal?: AbortSignal,
): ResultAsync<PlaceSearchResult, PlaceSearchError> | null {
  const usableToken = token.trim() === rejectedToken ? "" : token;
  if (trigger === "type") {
    return pickSearchProvider(usableToken) === "onemap"
      ? searchPlaces(query, usableToken, signal, { fallback: false })
      : null;
  }
  return searchPlaces(query, usableToken, signal);
}

/**
 * One search. With a token, OneMap; on a 401/403 the same query runs on
 * Nominatim (`fallback`, default on) or returns no hits, and
 * `tokenRejected` tells the UI to ask for a new token.
 */
export function searchPlaces(
  query: string,
  token: string,
  signal?: AbortSignal,
  options: { fallback?: boolean } = {},
): ResultAsync<PlaceSearchResult, PlaceSearchError> {
  const { fallback = true } = options;
  if (pickSearchProvider(token) === "nominatim") {
    return searchNominatim(query, false, signal);
  }
  return searchOneMap(query, token.trim(), signal)
    .map((hits): PlaceSearchResult => ({
      provider: "onemap",
      tokenRejected: false,
      suggestions: oneMapSuggestions(hits),
    }))
    .orElse((error): ResultAsync<PlaceSearchResult, PlaceSearchError> => {
      if (!isTokenRejected(error)) {
        return errAsync(error);
      }
      return fallback
        ? searchNominatim(query, true, signal)
        : okAsync({ provider: "onemap", suggestions: [], tokenRejected: true });
    });
}

/** Ids are per place (not per position), so a new search never reuses
 *  the id of a different place; repeated places are dropped. */
function oneMapSuggestions(hits: Array<OneMapHit>): Array<PlaceSuggestion> {
  const byId = new Map<string, PlaceSuggestion>();
  for (const hit of hits) {
    const id = `onemap-${hit.postal}-${hit.x}-${hit.y}-${hit.label}`;
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        label: hit.label,
        longitude: hit.longitude,
        latitude: hit.latitude,
      });
    }
  }
  return [...byId.values()];
}

function searchNominatim(
  query: string,
  tokenRejected: boolean,
  signal?: AbortSignal,
): ResultAsync<PlaceSearchResult, PlaceSearchError> {
  return nominatim.suggest(query, signal).map((suggestions) => ({
    provider: "nominatim",
    tokenRejected,
    suggestions,
  }));
}

/** Log text for a failed search: the error kind, plus the HTTP status
 *  when there is one. Never the token. */
export function describeSearchError(error: PlaceSearchError): string {
  return error.kind === "http-error"
    ? `http-error ${error.status}`
    : error.kind;
}
