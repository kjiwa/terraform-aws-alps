// Applies the site's design tokens, title and icon to a checked-out Alps tree.
//
// theme.css is the portal's token file: custom properties on :root named bg, surface,
// text, muted, border, accent, on-accent and focus, each a colour or
// light-dark(<colour>, <colour>), plus optional font-body and font-display. Anything
// else in it is ignored. Alps sets its colours as inline styles from THEME_BUNDLES at
// runtime, which beat any stylesheet, so the bundles are edited rather than overridden.
// A missing token leaves the Alps value for everything derived from it.
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { escapeText, PatchError, readInput, readSettings, remove, replaceOnce, rewrite, run } from "./lib/edit.mjs";

const COLOR_TOKENS = ["bg", "surface", "text", "muted", "border", "accent", "on-accent", "focus"];
const FONT_TOKENS = { "font-body": "--font-base", "font-display": "--font-heading" };
const STOCK_ICON_FILES = [
  "apple-touch-icon.png",
  "favicon-96x96.png",
  "favicon.ico",
  "site.webmanifest",
  "web-app-manifest-192x192.png",
  "web-app-manifest-512x512.png",
];
const STOCK_ICON_LINKS = `  <link rel="icon" type="image/png" href="/favicon-96x96.png" sizes="96x96" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="shortcut icon" href="/favicon.ico" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/site.webmanifest" />`;

const rootTokens = (css) => {
  const tokens = {};
  for (const [, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const declaration of body.split(";")) {
      const [name, value] = declaration.split(/:(.*)/s);
      const key = name.trim().replace(/^--/, "");
      if (value !== undefined && name.trim().startsWith("--") && (COLOR_TOKENS.includes(key) || key in FONT_TOKENS)) {
        tokens[key] = value.trim();
      }
    }
  }
  return tokens;
};

const splitTopLevel = (text) => {
  const parts = [];
  let depth = 0;
  let start = 0;
  [...text].forEach((char, index) => {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  });
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
};

const checked = (name, value, forbidden) => {
  if (forbidden.test(value)) throw new PatchError(`theme.css: --${name} holds a value the build will not place: ${value}`);
  return value;
};

const colorPair = (name, value) => {
  checked(name, value, /['"\;{}<>@\n]|url\(/i);
  const inner = value.match(/^light-dark\((.*)\)$/s)?.[1];
  if (inner === undefined) return [value, value];
  const parts = splitTopLevel(inner);
  if (parts.length !== 2) throw new PatchError(`theme.css: --${name}: light-dark() takes two colours`);
  return parts;
};

const themes = (tokens) => {
  const light = {};
  const dark = {};
  for (const name of COLOR_TOKENS.filter((key) => key in tokens)) {
    [light[name], dark[name]] = colorPair(name, tokens[name]);
  }
  return { light, dark };
};

const mix = (a, pct, b) => (a && b ? `color-mix(in srgb, ${a} ${pct}%, ${b})` : undefined);

const colors = (t) => ({
  "bg-primary": t.bg,
  "bg-secondary": t.surface,
  "bg-tertiary": mix(t.text, 6, t.bg),
  "bg-selected": mix(t.accent, 14, t.bg),
  "bg-starred": mix(t.accent, 6, "transparent"),
  "text-primary": t.text,
  "text-sender-read": t.muted,
  "text-secondary": t.muted,
  "text-muted": t.muted,
  "border-color": t.border,
  "accent-color": t.accent,
  "accent-hover": mix(t.accent, 80, t.text),
  "accent-light": mix(t.accent, 16, t.bg),
  "hover-color": mix(t.text, 7, "transparent"),
});

const extraTokens = (t) => ({ "on-accent": t["on-accent"], focus: t.focus });

const defined = (entries) => Object.entries(entries).filter(([, value]) => value !== undefined);

const setBundleColors = (text, id, values) => {
  const start = text.indexOf(`'${id}': {`);
  const end = text.indexOf("\n  },", start);
  if (start < 0 || end < 0) throw new PatchError(`bundle not found: ${id}`);
  let block = text.slice(start, end);
  for (const [key, value] of defined(values)) {
    block = replaceOnce(block, new RegExp(`'${key}':\\s*'[^']*'`), `'${key}': '${value}'`);
  }
  return text.slice(0, start) + block + text.slice(end);
};

const addBundleTokens = (text, id, name, values) => {
  const entries = defined(values);
  if (entries.length === 0) return text;
  const anchor = `id: '${id}',\n    name: '${name}',`;
  const tokens = entries.map(([key, value]) => `'${key}': '${value}'`).join(", ");
  return replaceOnce(text, anchor, `id: '${id}',\n    tokens: { ${tokens} },\n    name: '${name}',`);
};

const patchBundles = (alpsDir, { light, dark }) => {
  rewrite(alpsDir, "frontend/src/store/themes.ts", (text) => {
    let out = setBundleColors(text, "alps-light", colors(light));
    out = setBundleColors(out, "alps-dark", colors(dark));
    out = addBundleTokens(out, "alps-light", "Alps Light", extraTokens(light));
    return addBundleTokens(out, "alps-dark", "Alps Dark", extraTokens(dark));
  });
  if (light["on-accent"] || dark["on-accent"]) {
    rewrite(alpsDir, "frontend/src/components/alps-button.ts", (text) =>
      replaceOnce(
        text,
        `:host([variant="primary"]) button {\n      background-color: var(--accent-fill, #3b82f6);\n      color: #ffffff;`,
        `:host([variant="primary"]) button {\n      background-color: var(--accent-fill, #3b82f6);\n      color: var(--on-accent, #ffffff);`,
      ),
    );
  }
  if (light.focus || dark.focus) {
    rewrite(alpsDir, "frontend/src/components/alps-button.ts", (text) =>
      replaceOnce(
        text,
        "outline: 2px solid var(--accent-color, #005A9E);",
        "outline: 2px solid var(--focus, var(--accent-color, #005A9E));",
      ),
    );
  }
};

// The families name fonts the visitor's system has; no webfont is fetched.
const patchFonts = (alpsDir, tokens) => {
  for (const [name, property] of Object.entries(FONT_TOKENS)) {
    if (!(name in tokens)) continue;
    const value = checked(name, tokens[name], /[{};<>@\\\n]|url\(/i);
    rewrite(alpsDir, "frontend/src/index.css", (text) =>
      replaceOnce(text, new RegExp(`${property}:[^;]*;`), `${property}: ${value};`),
    );
  }
};

const iconParts = (svg) => {
  if (/<script|<foreignObject|\son\w+\s*=/i.test(svg)) throw new PatchError("icon.svg: scripts are not allowed");
  const open = svg.match(/<svg\b([^>]*)>/);
  if (!open) throw new PatchError("icon.svg: no <svg> element");
  const box = open[1].match(/viewBox="([^"]+)"/)?.[1];
  const size = [open[1].match(/\bwidth="(\d+)/)?.[1], open[1].match(/\bheight="(\d+)/)?.[1]];
  const viewBox = box ?? (size.every(Boolean) ? `0 0 ${size[0]} ${size[1]}` : undefined);
  if (!viewBox) throw new PatchError("icon.svg: needs a viewBox or a width and height");
  let inner = svg
    .slice(open.index + open[0].length)
    .replace(/<\/svg>\s*$/, "")
    .replace(/<title[^>]*>[\s\S]*?<\/title>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/xlink:href=/g, "href=");
  // The sprite shares one id space with the page.
  for (const [, id] of inner.matchAll(/\sid="([^"]+)"/g)) {
    inner = inner
      .replaceAll(`id="${id}"`, `id="site-${id}"`)
      .replaceAll(`url(#${id})`, `url(#site-${id})`)
      .replaceAll(`href="#${id}"`, `href="#site-${id}"`);
  }
  return { viewBox, inner };
};

// Alps's code names two of the stock files; the icon stands in for both.
const patchIcon = (alpsDir, inputsDir) => {
  const svg = readInput(inputsDir, "icon.svg");
  const { viewBox, inner } = iconParts(svg);
  rewrite(alpsDir, "frontend/public/assets/icons/sprite.svg", (text) =>
    replaceOnce(
      text,
      /<symbol id="edelweiss"[\s\S]*?<\/symbol>/,
      `<symbol id="edelweiss" viewBox="${viewBox}">${inner}</symbol>`,
    ),
  );
  STOCK_ICON_FILES.forEach((file) => remove(alpsDir, join("frontend/public", file)));
  copyFileSync(join(inputsDir, "icon.svg"), join(alpsDir, "frontend/public/favicon.svg"));
  rewrite(alpsDir, "frontend/src/pages/mailbox-page.ts", (text) =>
    replaceOnce(text, "icon: '/apple-touch-icon.png'", "icon: '/favicon.svg'"),
  );
  rewrite(alpsDir, "frontend/src/components/app-root.ts", (text) =>
    replaceOnce(text, "fetch('/site.webmanifest'", "fetch('/favicon.svg'"),
  );
  rewrite(alpsDir, "frontend/index.html", (text) =>
    replaceOnce(
      text,
      STOCK_ICON_LINKS,
      `  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />\n  <link rel="apple-touch-icon" href="/favicon.svg" />`,
    ),
  );
};

const themeColorMetas = ({ light, dark }) =>
  light.bg && dark.bg
    ? `\n  <meta name="theme-color" media="(prefers-color-scheme: light)" content="${escapeText(light.bg)}" />` +
      `\n  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${escapeText(dark.bg)}" />`
    : "";

const patchTitle = (alpsDir, title, scheme) => {
  const escaped = escapeText(title);
  rewrite(alpsDir, "frontend/index.html", (text) =>
    replaceOnce(text, "<title>Webmail</title>", `<title>${escaped}</title>${themeColorMetas(scheme)}`),
  );
  rewrite(alpsDir, "frontend/src/components/app-header.ts", (text) =>
    replaceOnce(text, '<div class="logo">', `<div class="logo" title="${escaped}">`),
  );
};

run("patch-10-theme", (alpsDir, inputsDir) => {
  const { title } = readSettings(inputsDir);
  const tokens = rootTokens(readInput(inputsDir, "theme.css"));
  const scheme = themes(tokens);
  if (Object.keys(tokens).length > 0) {
    patchBundles(alpsDir, scheme);
    patchFonts(alpsDir, tokens);
  }
  if (readInput(inputsDir, "icon.svg").trim() !== "") patchIcon(alpsDir, inputsDir);
  patchTitle(alpsDir, title, scheme);
});
