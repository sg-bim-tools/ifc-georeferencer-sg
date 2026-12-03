export type PickedIfcFile =
  { kind: "file"; file: File } | { kind: "error"; message: string };

/** Which of the dropped / picked files opens: the first one only (extras are
 *  ignored — we georef one model at a time), and only if it ends in `.ifc`. */
export function pickIfcFile(files: ReadonlyArray<File>): PickedIfcFile {
  const first = files[0];
  if (!first) {
    return {
      kind: "error",
      message: "Drop an .ifc file — that wasn't a file.",
    };
  }
  if (!first.name.toLowerCase().endsWith(".ifc")) {
    return { kind: "error", message: `"${first.name}" is not an .ifc file.` };
  }
  return { kind: "file", file: first };
}
