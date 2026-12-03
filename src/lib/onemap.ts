import { z } from "zod";
import {
  ResultAsync,
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
} from "neverthrow";

/**
 * OneMap (Singapore Land Authority) search: addresses, postal codes,
 * buildings. Needs the user's own API token.
 * Docs: https://www.onemap.gov.sg/apidocs/search
 *
 * The token goes only in the Authorization header, as the bare token (the
 * docs' sample request sends `'Authorization': authToken`, no "Bearer").
 * Never put it in the URL or a log line.
 */

const SEARCH_URL = "https://www.onemap.gov.sg/api/common/elastic/search";

export interface OneMapRequest {
  url: string;
  headers: Record<string, string>;
}

export interface OneMapHit {
  label: string;
  /** Kept as a string: Singapore postal codes have leading zeros. */
  postal: string;
  /** SVY21 easting (m). */
  x: number;
  /** SVY21 northing (m). */
  y: number;
  latitude: number;
  longitude: number;
}

export type OneMapError =
  | { kind: "parse-failed"; cause: unknown }
  | { kind: "fetch-failed"; cause: unknown }
  | { kind: "http-error"; status: number }
  | { kind: "aborted" };

export type SearchProvider = "onemap" | "nominatim";

/** OneMap sends numbers as strings ("30381.1007417506"). */
const NumberLike = z
  .union([z.number(), z.string().trim().min(1)])
  .transform(Number)
  .pipe(z.number());

const HitSchema = z.object({
  ADDRESS: z.string(),
  POSTAL: z.string(),
  X: NumberLike,
  Y: NumberLike,
  LATITUDE: NumberLike,
  LONGITUDE: NumberLike,
});

const ResponseSchema = z.object({ results: z.array(HitSchema) });

export function buildOneMapSearchRequest(
  query: string,
  token: string,
  page = 1,
): OneMapRequest {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("searchVal", query);
  url.searchParams.set("returnGeom", "Y");
  url.searchParams.set("getAddrDetails", "Y");
  url.searchParams.set("pageNum", String(page));
  return { url: url.toString(), headers: { Authorization: token } };
}

export function parseOneMapSearch(
  json: unknown,
): Result<Array<OneMapHit>, OneMapError> {
  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) {
    return err({ kind: "parse-failed", cause: parsed.error });
  }
  return ok(
    parsed.data.results.map((hit) => ({
      label: hit.ADDRESS,
      postal: hit.POSTAL,
      x: hit.X,
      y: hit.Y,
      latitude: hit.LATITUDE,
      longitude: hit.LONGITUDE,
    })),
  );
}

export function pickSearchProvider(token?: string): SearchProvider {
  return token !== undefined && token.trim().length > 0
    ? "onemap"
    : "nominatim";
}

/** 401/403: the token expired or is wrong; the user must paste a new one. */
export function isTokenRejected(error: OneMapError): boolean {
  return (
    error.kind === "http-error" &&
    (error.status === 401 || error.status === 403)
  );
}

export function searchOneMap(
  query: string,
  token: string,
  signal?: AbortSignal,
): ResultAsync<Array<OneMapHit>, OneMapError> {
  const { url, headers } = buildOneMapSearchRequest(query, token);
  return ResultAsync.fromPromise(
    fetch(url, { signal, headers }),
    (cause): OneMapError =>
      cause instanceof DOMException && cause.name === "AbortError"
        ? { kind: "aborted" }
        : { kind: "fetch-failed", cause },
  ).andThen((response) => {
    if (!response.ok) {
      return errAsync<Array<OneMapHit>, OneMapError>({
        kind: "http-error",
        status: response.status,
      });
    }
    return ResultAsync.fromPromise(
      response.json() as Promise<unknown>,
      (cause): OneMapError => ({ kind: "parse-failed", cause }),
    ).andThen((json) => {
      const parsed = parseOneMapSearch(json);
      return parsed.isOk()
        ? okAsync<Array<OneMapHit>, OneMapError>(parsed.value)
        : errAsync<Array<OneMapHit>, OneMapError>(parsed.error);
    });
  });
}
