// Shared by the patch-*.mjs scripts. Every rewrite names the text it replaces and
// must find it exactly once, so an upstream change fails the build instead of the page.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export class PatchError extends Error {}

const describe = (anchor) => {
  const text = typeof anchor === "string" ? JSON.stringify(anchor) : String(anchor);
  return text.length > 100 ? `${text.slice(0, 97)}...` : text;
};

const countMatches = (text, anchor) =>
  typeof anchor === "string"
    ? text.split(anchor).length - 1
    : (text.match(new RegExp(anchor.source, anchor.flags.replace("g", "") + "g")) ?? []).length;

export const replaceOnce = (text, anchor, replacement) => {
  const count = countMatches(text, anchor);
  if (count !== 1) {
    throw new PatchError(`expected exactly one match for ${describe(anchor)}, found ${count}`);
  }
  return text.replace(anchor, () => replacement);
};

export const rewrite = (alpsDir, relPath, fn) => {
  const path = join(alpsDir, relPath);
  if (!existsSync(path)) throw new PatchError(`${relPath}: file not found`);
  try {
    writeFileSync(path, fn(readFileSync(path, "utf8")));
  } catch (error) {
    if (error instanceof PatchError) throw new PatchError(`${relPath}: ${error.message}`);
    throw error;
  }
};

export const remove = (alpsDir, relPath) => {
  const path = join(alpsDir, relPath);
  if (!existsSync(path)) throw new PatchError(`${relPath}: file not found`);
  rmSync(path);
};

export const readInput = (inputsDir, name) => {
  const path = join(inputsDir, name);
  if (!existsSync(path)) throw new PatchError(`${name}: missing from the build inputs`);
  return readFileSync(path, "utf8");
};

export const readSettings = (inputsDir) => {
  const settings = JSON.parse(readInput(inputsDir, "settings.json"));
  if (typeof settings.title !== "string" || settings.title === "") {
    throw new PatchError("settings.json: title is required");
  }
  return settings;
};

// The text is placed in HTML and in template literals, so every character with a
// meaning in either becomes an entity.
export const escapeText = (text) =>
  text.replace(/[&<>"'`$\\]/g, (char) => `&#${char.charCodeAt(0)};`);

export const run = (name, main) => {
  const [alpsDir, inputsDir] = process.argv.slice(2);
  if (!alpsDir || !inputsDir) {
    console.error(`usage: ${name}.mjs <alps-dir> <inputs-dir>`);
    process.exit(2);
  }
  try {
    main(alpsDir, inputsDir);
  } catch (error) {
    if (!(error instanceof PatchError)) throw error;
    console.error(`${name}: ${error.message}`);
    process.exit(1);
  }
};
