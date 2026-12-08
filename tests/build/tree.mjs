// A pristine copy of the pinned Alps frontend per test, and a runner for the patches.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const BUILD_DIR = join(root, "build");

const scratch = mkdtempSync(join(tmpdir(), "alps-test-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
export const tempDir = (prefix) => mkdtempSync(join(scratch, prefix));

export const SUITE = {
  name: "Example Suite",
  url: "https://portal.example.test/",
  apps: [
    { name: "Docs", url: "https://docs.example.test/" },
    { name: "Test Mail", url: "https://mail.example.test/" },
  ],
};

export const SUITE_KIT = "/* suite-kit 1 */\n:root, :host { --bar: 3.5rem; }\n.suite-bar { height: calc(var(--bar) + 1px); }\n";

export const SETTINGS = {
  title: "Test Mail",
  alps_ref: "0".repeat(40),
  host: "mail.example.test",
  portal_url: "https://portal.example.test/",
};

const pinnedRef = () =>
  readFileSync(join(root, "variables.tf"), "utf8").match(/variable "alps_ref"[\s\S]*?default\s*=\s*"([0-9a-f]{40})"/)[1];

const fetchPinned = () => {
  const dir = tempDir("alps-pinned-");
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: "pipe", timeout: 120000 });
  git("init", "-q");
  git("fetch", "-q", "--depth", "1", "https://github.com/migadu/alps", pinnedRef());
  git("checkout", "-q", "FETCH_HEAD");
  return dir;
};

// ALPS_DIR names a checkout of the pinned ref; without it the ref is fetched. Returns
// null, so the caller can skip, when a developer is offline.
export const pinnedTree = () => {
  if (process.env.ALPS_DIR) return process.env.ALPS_DIR;
  try {
    return fetchPinned();
  } catch (error) {
    if (process.env.CI) throw error;
    return null;
  }
};

export const SKIP_MESSAGE = "no pinned Alps tree: set ALPS_DIR to a checkout of the alps_ref in variables.tf, or allow network access";

export const copyTree = (pristine) => {
  const dir = tempDir("alps-copy-");
  cpSync(join(pristine, "frontend"), join(dir, "frontend"), {
    recursive: true,
    filter: (path) => !path.includes("node_modules"),
  });
  cpSync(join(pristine, "plugins"), join(dir, "plugins"), { recursive: true });
  mkdirSync(join(dir, "cmd/alps"), { recursive: true });
  cpSync(join(pristine, "cmd/alps/plugins.go"), join(dir, "cmd/alps/plugins.go"));
  return dir;
};

export const writeInputs = (overrides = {}) => {
  const dir = tempDir("alps-inputs-");
  const files = { "theme.css": "", "icon.svg": "", "suite.css": SUITE_KIT, ...overrides };
  files["settings.json"] ??= JSON.stringify(SETTINGS);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  cpSync(join(BUILD_DIR, "suite"), join(dir, "suite"), { recursive: true });
  return dir;
};

// Puts the spine's own build/plugins/NAME directories into an inputs directory.
export const addPlugins = (inputsDir, names) => {
  for (const name of names) {
    cpSync(join(BUILD_DIR, "plugins", name), join(inputsDir, "plugins", name), { recursive: true });
  }
  return inputsDir;
};

export const runPatch = (name, alpsDir, inputsDir, buildDir = BUILD_DIR) =>
  spawnSync("node", [join(buildDir, name), alpsDir, inputsDir], { encoding: "utf8" });

// A released tag's build/ directory, to compare what a release made of the same tree. Null,
// so the caller can skip, when a developer has no such tag.
export const releasedBuild = (tag) => {
  try {
    const dir = tempDir("alps-release-");
    const archive = execFileSync("git", ["-C", root, "archive", tag, "build"], { maxBuffer: 64 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-C", dir], { input: archive });
    return join(dir, "build");
  } catch (error) {
    if (process.env.CI) throw error;
    return null;
  }
};

export const read = (alpsDir, relPath) => readFileSync(join(alpsDir, relPath), "utf8");
export const write = (alpsDir, relPath, text) => writeFileSync(join(alpsDir, relPath), text);

export const snapshot = (dir) => {
  const hashes = {};
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else hashes[relative(dir, path)] = createHash("sha1").update(readFileSync(path)).digest("hex");
    }
  };
  walk(dir);
  return hashes;
};

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><title>x</title><defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient></defs><rect width="32" height="32" fill="url(#g)"/></svg>`;

