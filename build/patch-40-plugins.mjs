// Adds the Go plugins in the build inputs' plugins/ directory to the Alps tree: each
// is copied to plugins/NAME, imported in cmd/alps/plugins.go, and, when it has an
// icons.svg, its symbols are appended to the icon sprite. A plugin's frontend/ is
// picked up by the Alps frontend build from the copied tree. Without a plugins/
// directory the patch does nothing.
import { cpSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PatchError, readInput, replaceOnce, rewrite, run } from "./lib/edit.mjs";

const REGISTRY = "cmd/alps/plugins.go";
const SPRITE = "frontend/public/assets/icons/sprite.svg";
const IMPORT_ANCHOR = '\t_ "github.com/migadu/alps/plugins/gpg"\n';
const SPRITE_END = "</svg>";

const pluginNames = (inputsDir) => {
  const dir = join(inputsDir, "plugins");
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).sort();
  for (const name of names) {
    if (!/^[a-z][a-z0-9]*$/.test(name)) {
      throw new PatchError(`plugins/${name}: a plugin directory is a lowercase Go package name`);
    }
  }
  return names;
};

const copyPlugin = (alpsDir, inputsDir, name) => {
  const target = join(alpsDir, "plugins", name);
  if (existsSync(target)) throw new PatchError(`plugins/${name}: already exists in the Alps tree`);
  cpSync(join(inputsDir, "plugins", name), target, { recursive: true });
};

run("patch-40-plugins", (alpsDir, inputsDir) => {
  for (const name of pluginNames(inputsDir)) {
    copyPlugin(alpsDir, inputsDir, name);
    rewrite(alpsDir, REGISTRY, (text) =>
      replaceOnce(text, IMPORT_ANCHOR, `\t_ "github.com/migadu/alps/plugins/${name}"\n${IMPORT_ANCHOR}`));
    if (existsSync(join(inputsDir, "plugins", name, "icons.svg"))) {
      const icons = readInput(inputsDir, `plugins/${name}/icons.svg`);
      rewrite(alpsDir, SPRITE, (text) => replaceOnce(text, SPRITE_END, `${icons}${SPRITE_END}`));
    }
  }
});
