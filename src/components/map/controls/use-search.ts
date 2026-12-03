// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { emitLog } from "../../../lib/log";
import { pickSearchProvider, type SearchProvider } from "../../../lib/onemap";
import {
  describeSearchError,
  searchFor,
  type PlaceSuggestion,
  type SearchTrigger,
} from "../../../lib/place-search";

const DEBOUNCE_MS = 220;
const MIN_QUERY_LEN = 2;

interface ShownResult {
  /** The query these suggestions answer. */
  query: string;
  suggestions: Array<PlaceSuggestion>;
}

interface UsePlaceSearchResult {
  suggestions: Array<PlaceSuggestion>;
  loading: boolean;
  /** OneMap (searched as you type) or OpenStreetMap (searched on submit). */
  provider: SearchProvider;
  /** True until the current query has been submitted (OpenStreetMap only). */
  awaitingSubmit: boolean;
  /** OneMap refused this token (401/403); it is not sent again until it
   *  changes. */
  tokenRejected: boolean;
  /** Explicit search (Enter). The only way OpenStreetMap is queried. */
  submit: () => void;
  /** Counts answers to `submit()`; lets the box reopen its list. */
  submitAnswers: number;
}

const NO_SUGGESTIONS: Array<PlaceSuggestion> = [];

/**
 * Place search for the map's search box. OneMap: debounced search as you
 * type. OpenStreetMap (Nominatim): one request per `submit()` — its usage
 * policy forbids client-side auto-complete (see `lib/place-search.ts`).
 * The token is never logged.
 */
export function usePlaceSearch(
  query: string,
  token: string,
): UsePlaceSearchResult {
  const trimmed = query.trim();
  const cleanToken = token.trim();
  const longEnough = trimmed.length >= MIN_QUERY_LEN;
  // In memory only: a token OneMap refused, so we stop sending it.
  const [rejectedToken, setRejectedToken] = useState<string | null>(null);
  const tokenRejected = cleanToken.length > 0 && cleanToken === rejectedToken;
  const provider: SearchProvider = tokenRejected
    ? "nominatim"
    : pickSearchProvider(cleanToken);
  const typeAhead = provider === "onemap";

  const [shown, setShown] = useState<ShownResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitAnswers, setSubmitAnswers] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  function start(trigger: SearchTrigger) {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const request = searchFor(
      trigger,
      trimmed,
      cleanToken,
      rejectedToken,
      abort.signal,
    );
    if (!request) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void request.then((result) => {
      if (abort.signal.aborted) {
        return;
      }
      setLoading(false);
      if (trigger === "submit") {
        setSubmitAnswers((n) => n + 1);
      }
      if (result.isErr()) {
        if (result.error.kind !== "aborted") {
          emitLog({
            level: "warn",
            message: `Address search failed: ${describeSearchError(result.error)}`,
          });
        }
        setShown({ query: trimmed, suggestions: [] });
        return;
      }
      const { tokenRejected: rejected, provider: answeredBy } = result.value;
      if (rejected) {
        setRejectedToken(cleanToken);
        emitLog({ level: "warn", message: "OneMap rejected the token." });
      }
      // Rejected while typing: no answer yet — the query now waits for a
      // submit to OpenStreetMap.
      setShown(
        rejected && answeredBy === "onemap"
          ? null
          : { query: trimmed, suggestions: result.value.suggestions },
      );
    });
  }

  const searchAsTyped = useEffectEvent(() => {
    start("type");
  });

  useEffect(() => {
    if (!typeAhead || !longEnough) {
      return;
    }
    debounceRef.current = globalThis.setTimeout(searchAsTyped, DEBOUNCE_MS);
    return () => {
      globalThis.clearTimeout(debounceRef.current);
    };
  }, [typeAhead, longEnough, trimmed, cleanToken]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const isCurrent = shown?.query === trimmed;
  return {
    suggestions: longEnough && isCurrent ? shown.suggestions : NO_SUGGESTIONS,
    loading: longEnough && (loading || (typeAhead && !isCurrent)),
    provider,
    awaitingSubmit: longEnough && !typeAhead && !isCurrent && !loading,
    tokenRejected,
    submit: () => {
      if (longEnough) {
        // A submit replaces any type-ahead search still waiting to fire.
        globalThis.clearTimeout(debounceRef.current);
        start("submit");
      }
    },
    submitAnswers,
  };
}
