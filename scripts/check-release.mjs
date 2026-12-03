// Release lint: fails if a shipped file still holds a private note or a
// pointer to files that are not published, and (after a build) if the
// licence files are missing from dist/.
//
//   node scripts/check-release.mjs [dir]     (dir defaults to ".")
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(process.argv[2] ?? ".");

// Matched case-insensitively.
const BANNED = [
  "ifcgref-corenetx",
  "check_corenet_sg",
  "chunyen",
  "/Users/",
  "CLAUDE.md",
  "PROGRESS.md",
  "prototype/",
  "docs/PLAN",
  "HANDOFF",
  "tests/",
  "(user, 20",
  "Done line",
  // The owner's own model and site: never in public files.
  "A0105",
  "MK07-00668",
  "Gul Lane",
];

const DIST_FILES = ["LICENSE.txt", "NOTICE.txt", "THIRD_PARTY_LICENSES.txt"];

function walk(dir) {
  if (!existsSync(dir)) return [];
  if (statSync(dir).isFile()) return [dir];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    walk(join(dir, entry.name)),
  );
}

const shipped = [
  ...walk(join(root, "src")),
  ...walk(join(root, ".github")),
  ...walk(join(root, "index.html")),
  ...walk(join(root, "README.md")),
  ...walk(join(root, "NOTICE")),
  ...walk(join(root, "package.json")),
  ...walk(join(root, "scripts")).filter((f) =>
    /^build-.*\.mjs$|\.json$/.test(f.slice(f.lastIndexOf("/") + 1)),
  ),
];

// The built site: our own bundle and text files (not the big data folders).
// Third-party code can legitimately contain words like "tests/", so dist is
// checked only for owner and internal-note words.
const DIST_BANNED = BANNED.filter((w) => !["tests/", "Done line"].includes(w));
const distFiles = walk(join(root, "dist")).filter(
  (f) => /\.(js|css|html|txt)$/.test(f) && !f.includes("/data/"),
);

const problems = [];
const scan = (file, words) => {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    for (const word of words) {
      if (lower.includes(word.toLowerCase())) {
        problems.push(
          `${relative(root, file)}:${index + 1}  [${word}]  ${line.trim().slice(0, 120)}`,
        );
      }
    }
  });
};
for (const file of shipped) scan(file, BANNED);
for (const file of distFiles) scan(file, DIST_BANNED);

// Our own identity, not the original project's.
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (pkg.name !== "ifc-georeferencer-sg") problems.push(`package.json name is "${pkg.name}", expected "ifc-georeferencer-sg"`);
if (pkg.author) problems.push("package.json still has an author field (the original project's)");
if (pkg.license !== "Apache-2.0") problems.push("package.json license is not Apache-2.0");
const repo = readFileSync(join(root, "src/lib/repo.ts"), "utf8");
const url = (name) => repo.match(new RegExp(`${name}\\s*=\\s*"([^"]+)"`))?.[1];
if (!url("REPO_URL") || url("REPO_URL") === url("UPSTREAM_URL")) problems.push("src/lib/repo.ts: REPO_URL must point at this app's own repository, not upstream");

// Apache-2.0 §4(b): every shipped file changed from the original project
// carries a "modified" note. Checked when the original is available as the
// git ref upstream/main (the dev repo); skipped in a copy without it.
const MODIFIED_NOTE = "Modified from IFC Georeferencer by Bedrock.engineer";
const NO_COMMENTS = /\.(json|md|png|jpg|svg|ifc|bin)$|(^|\/)NOTICE$|(^|\/)LICENSE$/;
let changed = [];
try {
  changed = execFileSync("git", ["-C", root, "diff", "--name-only", "--diff-filter=M", "upstream/main", "--", "."], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    .split("\n")
    .filter(Boolean);
} catch {
  console.log("check:release: no upstream/main ref here, modified-note check skipped.");
}
const shippedSet = new Set(shipped.map((f) => relative(root, f)));
for (const file of changed) {
  if (!shippedSet.has(file) || NO_COMMENTS.test(file) || !existsSync(join(root, file))) continue;
  const head = readFileSync(join(root, file), "utf8").split("\n").slice(0, 3).join("\n");
  if (!head.includes(MODIFIED_NOTE)) problems.push(`${file}: changed from the original but has no "${MODIFIED_NOTE}" note in its first lines`);
}

if (existsSync(join(root, "dist"))) {
  for (const name of DIST_FILES) {
    if (!existsSync(join(root, "dist", name))) {
      problems.push(`dist/${name} is missing (run npm run build)`);
    }
  }
}

if (problems.length > 0) {
  console.error(`check:release found ${problems.length} problem(s):\n`);
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`check:release: ${shipped.length} shipped files and ${distFiles.length} built files clean.`);
