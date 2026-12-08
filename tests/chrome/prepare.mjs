// Lays out what build.sh builds from: the pinned Alps tree, and the inputs the module
// would upload for a neutral suite of three apps with a long name.
//
//   prepare.mjs WORK_DIR KIT_CSS
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUILD_DIR, copyTree, pinnedTree, SKIP_MESSAGE } from "../build/tree.mjs";
import { FIXTURE_THEME, FIXTURE_ICON, FIXTURE_SETTINGS } from "./fixture.mjs";

const [work, kit] = process.argv.slice(2);
if (!work || !kit) {
  console.error("usage: prepare.mjs WORK_DIR KIT_CSS");
  process.exit(2);
}

const pristine = pinnedTree();
if (!pristine) {
  console.error(SKIP_MESSAGE);
  process.exit(1);
}

rmSync(join(work, "alps"), { recursive: true, force: true });
rmSync(join(work, "inputs"), { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(copyTree(pristine), join(work, "alps"), { recursive: true });

const inputs = join(work, "inputs");
cpSync(BUILD_DIR, inputs, { recursive: true });
writeFileSync(join(inputs, "theme.css"), FIXTURE_THEME);
writeFileSync(join(inputs, "icon.svg"), FIXTURE_ICON);
writeFileSync(join(inputs, "settings.json"), JSON.stringify(FIXTURE_SETTINGS));
writeFileSync(join(inputs, "suite.css"), readFileSync(kit, "utf8"));
