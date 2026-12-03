/**
 * Geometry extracted from the open model, tagged with the epoch it was
 * extracted at. Workspace bumps the epoch after rewriting the model (Fix,
 * baked-origin repairs); until the re-extract lands, the old extract is in
 * the old local frame and must not be projected through the new transform
 * (right after a Fix that framed the camera at SVY21 (0, 0)).
 */
export interface EpochExtract<T> {
  epoch: number;
  value: T;
}

/** The extract when it belongs to `epoch`, else null (still extracting). */
export function currentExtract<T>(
  state: EpochExtract<T> | null,
  epoch: number,
): T | null {
  return state?.epoch === epoch ? state.value : null;
}
