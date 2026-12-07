// Applies the site's design tokens, title and icon to a checked-out Alps tree.
//
// theme.css is the portal's token file: custom properties on :root named bg, surface,
// text, muted, border, accent, on-accent and focus, each a colour or
// light-dark(<colour>, <colour>), plus optional font-body and font-display.
// A missing token leaves the Alps value for everything derived from it.
//
// --alps-<key> sets one Alps colour or fill (see ALPS_COLORS and ALPS_FILLS) in place of
// the derived value, and --theme-color replaces bg in the theme-color metas. With a fonts/
// directory in the inputs, the file's @font-face rules are served from it. Anything else in
// the file is ignored. settings.json's login_title puts the title on the sign-in card.
//
// Alps sets its colours as inline styles from THEME_BUNDLES at runtime, which beat any
// stylesheet, so the bundles are edited rather than overridden.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { escapeText, PatchError, readInput, readSettings, remove, replaceOnce, rewrite, run } from "./lib/edit.mjs";

const COLOR_TOKENS = ["bg", "surface", "text", "muted", "border", "accent", "on-accent", "focus"];
const FONT_TOKENS = { "font-body": "--font-base", "font-display": "--font-heading" };
const ALPS_COLORS = [
  "bg-primary", "bg-secondary", "bg-tertiary", "bg-selected", "bg-starred",
  "text-primary", "text-sender-read", "text-secondary", "text-muted", "border-color",
  "accent-color", "accent-hover", "accent-light", "success", "warning", "error", "hover-color",
];
const ALPS_FILLS = ["accent-fill", "accent-fill-hover", "accent-fill-border"];
const OVERRIDE = "alps-";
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

const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const isColorToken = (key) => {
  if (key.startsWith(OVERRIDE)) {
    const target = key.slice(OVERRIDE.length);
    if (![...ALPS_COLORS, ...ALPS_FILLS].includes(target)) {
      throw new PatchError(`theme.css: --${key} names no Alps colour`);
    }
    return true;
  }
  return key === "theme-color" || COLOR_TOKENS.includes(key);
};

const rootTokens = (css) => {
  const tokens = {};
  for (const [, body] of withoutComments(css).matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const declaration of body.split(";")) {
      const [name, value] = declaration.split(/:(.*)/s);
      const key = name.trim().replace(/^--/, "");
      if (value !== undefined && name.trim().startsWith("--") && (isColorToken(key) || key in FONT_TOKENS)) {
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
  for (const name of Object.keys(tokens).filter((key) => !(key in FONT_TOKENS))) {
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

const overrides = (t, keys) =>
  Object.fromEntries(keys.filter((key) => `${OVERRIDE}${key}` in t).map((key) => [key, t[`${OVERRIDE}${key}`]]));

const bundleColors = (t) => ({ ...colors(t), ...overrides(t, ALPS_COLORS) });

const extraTokens = (t) => ({ "on-accent": t["on-accent"], focus: t.focus, ...overrides(t, ALPS_FILLS) });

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
    let out = setBundleColors(text, "alps-light", bundleColors(light));
    out = setBundleColors(out, "alps-dark", bundleColors(dark));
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

// A family is fetched only when the inputs carry its files; see patchFontFaces.
const patchFonts = (alpsDir, tokens) => {
  for (const [name, property] of Object.entries(FONT_TOKENS)) {
    if (!(name in tokens)) continue;
    const value = checked(name, tokens[name], /[{};<>@\\\n]|url\(/i);
    rewrite(alpsDir, "frontend/src/index.css", (text) =>
      replaceOnce(text, new RegExp(`${property}:[^;]*;`), `${property}: ${value};`),
    );
  }
};

const fontFile = (inputsDir, url) => {
  const name = basename(url);
  if (!existsSync(join(inputsDir, "fonts", name))) throw new PatchError(`fonts/${name}: missing from the build inputs`);
  return name;
};

// Every url() is pointed at the copied file, so no rule can fetch from elsewhere.
const patchFontFaces = (alpsDir, inputsDir, css) => {
  if (!existsSync(join(inputsDir, "fonts"))) return;
  const rules = withoutComments(css).match(/@font-face\s*\{[^}]*\}/g);
  if (!rules) throw new PatchError("theme.css: fonts/ is given but there is no @font-face rule");
  const files = new Map();
  const faces = rules.join("\n").replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (_, quote, url) => {
    const name = fontFile(inputsDir, url);
    if ((files.get(name) ?? url) !== url) throw new PatchError(`theme.css: two URLs name ${name}`);
    files.set(name, url);
    return `url("/fonts/${name}")`;
  });
  if (/url\((?!"\/fonts\/)/i.test(faces)) throw new PatchError("theme.css: an @font-face url() the build cannot rewrite");
  mkdirSync(join(alpsDir, "frontend/public/fonts"), { recursive: true });
  for (const name of files.keys()) copyFileSync(join(inputsDir, "fonts", name), join(alpsDir, "frontend/public/fonts", name));
  rewrite(alpsDir, "frontend/src/index.css", (text) => `${faces}\n${text}`);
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

const themeColorMetas = ({ light, dark }) => {
  const [lightColor, darkColor] = [light, dark].map((t) => t["theme-color"] ?? t.bg);
  return lightColor && darkColor
    ? `\n  <meta name="theme-color" media="(prefers-color-scheme: light)" content="${escapeText(lightColor)}" />` +
        `\n  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${escapeText(darkColor)}" />`
    : "";
};

const patchLoginTitle = (alpsDir, title) => {
  rewrite(alpsDir, "frontend/src/pages/login-page.ts", (text) =>
    replaceOnce(
      text,
      "<alps-auth-card\n        branded\n",
      `<alps-auth-card\n        branded\n        title="${escapeText(title)}"\n`,
    ),
  );
};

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
  const { title, login_title: loginTitle } = readSettings(inputsDir);
  const css = readInput(inputsDir, "theme.css");
  const tokens = rootTokens(css);
  const scheme = themes(tokens);
  if (Object.keys(tokens).length > 0) {
    patchBundles(alpsDir, scheme);
    patchFonts(alpsDir, tokens);
  }
  patchFontFaces(alpsDir, inputsDir, css);
  if (readInput(inputsDir, "icon.svg").trim() !== "") patchIcon(alpsDir, inputsDir);
  patchTitle(alpsDir, title, scheme);
  if (loginTitle === true) patchLoginTitle(alpsDir, title);
});
