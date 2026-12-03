/** SVY21 / Singapore TM: the CRS CORENET X expects. Used when the model names none. */
export const DEFAULT_EPSG_CODE = 3414;

/**
 * Whether to nag about a missing vertical datum for this horizontal-only
 * CRS. Not for SVY21 (3414): CORENET X takes it without one (user
 * decision 2026-12-02).
 */
export function needsVerticalDatumHint(code: number): boolean {
  return code !== DEFAULT_EPSG_CODE;
}
