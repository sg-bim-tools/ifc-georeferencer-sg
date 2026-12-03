// Writes public/THIRD_PARTY_LICENSES.txt: the license text of every package
// the built site ships (production dependencies and what they pull in, plus
// dev packages whose data is shipped, see SHIPPED_DEV). Bundling strips most
// license comments, so this file carries the notices. Also copies LICENSE and
// NOTICE into public/ (as .txt, so browsers show them) so the site serves them. All three are generated files
// (gitignored). Fails if a package has no license text (add one under
// scripts/licenses/).
import { copyFile, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
// Dev dependencies whose content ends up in the site:
// epsg-index is the source of public/crs-index.json (scripts/build-crs-manifest.mjs).
const SHIPPED_DEV = ["epsg-index"];
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.|-|$)/i;

// Resolve like Node: nested node_modules first, then the top level.
function find(name, from) {
  for (let base = from; ; base = base.slice(0, base.lastIndexOf("/node_modules/"))) {
    const key = `${base}/node_modules/${name}`;
    if (lock.packages[key]) return key;
    if (!base.includes("/node_modules/")) break;
  }
  return lock.packages[`node_modules/${name}`] ? `node_modules/${name}` : undefined;
}

const seen = new Map();
const walk = (name, from) => {
  const key = find(name, from);
  if (!key || seen.has(key)) return;
  seen.set(key, lock.packages[key]);
  for (const dep of Object.keys(lock.packages[key].dependencies ?? {})) walk(dep, key);
};
for (const name of [...Object.keys(pkg.dependencies), ...SHIPPED_DEV]) walk(name, "");

const sections = [];
const missing = [];
for (const [key, info] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
  const name = key.slice(key.lastIndexOf("node_modules/") + 13);
  const dir = join(root, key);
  const files = (await readdir(dir)).filter((f) => LICENSE_FILE.test(f)).sort();
  let texts = await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")));
  if (texts.length === 0) {
    const fallback = join(root, "scripts/licenses", `${name.replace("/", "__")}.txt`);
    texts = await readFile(fallback, "utf8").then((t) => [t], () => []);
  }
  if (texts.length === 0) { missing.push(name); continue; }
  const repo = typeof info.repository === "string" ? info.repository : info.repository?.url;
  const src = /MPL/.test(info.license ?? "") ? `\nSource code: ${repo ?? `https://www.npmjs.com/package/${name}`}\n` : "";
  sections.push(`${"=".repeat(78)}\n${name} ${info.version} (${info.license ?? "see text"})${src}\n${texts.join("\n").trim()}\n`);
}
if (missing.length > 0) {
  console.error(`No license text for: ${missing.join(", ")}. Add it under scripts/licenses/.`);
  process.exit(1);
}
const head = `Third-party software in IFC Georeferencer SG\n\nThis site bundles the packages below. Each is used under its own license,\nreproduced here. IFC Georeferencer SG itself: see LICENSE and NOTICE.\n\n`;
await writeFile(join(root, "public/THIRD_PARTY_LICENSES.txt"), head + sections.join("\n"));
for (const file of ["LICENSE", "NOTICE"]) await copyFile(join(root, file), join(root, "public", `${file}.txt`));
console.log(`Wrote public/THIRD_PARTY_LICENSES.txt (${sections.length} packages), public/LICENSE.txt, public/NOTICE.txt`);
