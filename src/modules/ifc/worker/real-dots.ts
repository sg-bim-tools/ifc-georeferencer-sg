const QUOTE = 0x27;
const DOT = 0x2e;
const E = 0x45;

/**
 * web-ifc writes round numbers as `4E+07`; STEP wants a dot: `4.E+07`.
 * Returns a function to call on each chunk of the file in order (a number can
 * be cut by a chunk's end). Text in quotes is left alone.
 */
export function createRealDotter(): (
  chunk: Uint8Array<ArrayBuffer>,
) => Array<Uint8Array<ArrayBuffer>> {
  let isInText = false;
  // "start": after `(`, `,` or a sign. "digits": only digits since then.
  let number: "none" | "start" | "digits" = "none";
  return (chunk) => {
    const parts: Array<Uint8Array<ArrayBuffer>> = [];
    let from = 0;
    for (let at = 0; at < chunk.length; at++) {
      const byte = chunk[at]!;
      if (byte === QUOTE) {
        isInText = !isInText;
        number = "none";
      } else if (isInText) {
        continue;
      } else if (byte >= 0x30 && byte <= 0x39) {
        number = number === "none" ? "none" : "digits";
      } else if (byte === E && number === "digits") {
        parts.push(chunk.subarray(from, at), new Uint8Array([DOT]));
        from = at;
        number = "none";
      } else if (byte === 0x28 || byte === 0x2c) {
        number = "start";
      } else if (!(byte === 0x2d && number === "start")) {
        number = "none";
      }
    }
    parts.push(chunk.subarray(from));
    return parts;
  };
}
