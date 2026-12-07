import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addPlugins, copyTree, ICON_SVG, pinnedTree, read, runPatch, SETTINGS, SKIP_MESSAGE, snapshot, SUITE, writeInputs,
  write,
} from "./tree.mjs";

const PATCHES = ["patch-10-theme.mjs", "patch-20-paths.mjs", "patch-30-sso.mjs"];

const THEME_CSS = `
/* the portal's tokens */
:root {
  --bg: light-dark(#fafafa, #101010);
  --surface: light-dark(rgb(1, 2, 3), rgb(4, 5, 6));
  --text: light-dark(#111111, #eeeeee);
  --muted: #777777;
  --accent: light-dark(#0066cc, #66aaff);
  --on-accent: light-dark(#ffffff, #000000);
  --font-body: "Test Sans", system-ui, sans-serif;
  --font-display: Georgia, serif;
  --unrelated: hotpink;
  color-scheme: light dark;
}
`;

const FULL_INPUTS = { "theme.css": THEME_CSS, "icon.svg": ICON_SVG };
const FOCUS_INPUTS = { ...FULL_INPUTS, "theme.css": THEME_CSS.replace("--muted", "--focus: #ff00ff;\n  --muted") };

let pristine;
const skip = () => (pristine ? false : SKIP_MESSAGE);
before(() => {
  pristine = pinnedTree();
  if (!pristine) console.error(SKIP_MESSAGE);
});

const bundleValue = (text, bundle, key) => {
  const start = text.indexOf(`'${bundle}': {`);
  const block = text.slice(start, text.indexOf("\n  },", start));
  return block.match(new RegExp(`'${key}':\\s*'([^']*)'`))?.[1];
};

const patched = (names, inputs = FULL_INPUTS) => {
  const tree = copyTree(pristine);
  const inputsDir = writeInputs(inputs);
  for (const name of names) {
    const result = runPatch(name, tree, inputsDir);
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  }
  return { tree, inputsDir };
};

describe("every patch", { skip: skip() }, () => {
  for (const name of PATCHES) {
    test(`${name} changes the tree and fails cleanly when run twice`, () => {
      const tree = copyTree(pristine);
      const inputsDir = writeInputs(FULL_INPUTS);
      const before = snapshot(tree);
      assert.equal(runPatch(name, tree, inputsDir).status, 0);
      assert.notDeepEqual(snapshot(tree), before);

      const again = runPatch(name, tree, inputsDir);
      assert.equal(again.status, 1);
      assert.match(again.stderr, new RegExp(`^${name.replace(/\.mjs$/, "")}: .*(expected exactly one match|file not found)`, "m"));
      assert.doesNotMatch(again.stderr, /\n\s+at /);
    });
  }
});

const MISSING_ANCHORS = [
  ["patch-10-theme.mjs", "frontend/index.html", "Webmail</title>", (t) => t.replace("<title>Webmail</title>", "")],
  ["patch-10-theme.mjs", "frontend/index.html", "favicon-96x96", (t) => t.replace(/ *<link rel="icon" type="image\/png"[^\n]*\n/, "")],
  ["patch-10-theme.mjs", "frontend/public/assets/icons/sprite.svg", "edelweiss", (t) => t.replace(/<symbol id="edelweiss"[\s\S]*?<\/symbol>/, "")],
  ["patch-10-theme.mjs", "frontend/src/store/themes.ts", "Alps Dark", (t) => t.replace("id: 'alps-dark',\n    name: 'Alps Dark',", "")],
  ["patch-10-theme.mjs", "frontend/src/store/themes.ts", "bg-primary", (t) => t.replace("'bg-primary': '#ffffff'", "'bg-main': '#ffffff'")],
  ["patch-10-theme.mjs", "frontend/src/index.css", "font-base", (t) => t.replace("--font-base:", "--font-body:")],
  ["patch-10-theme.mjs", "frontend/src/components/alps-button.ts", "var(--accent-fill", (t) => t.replace("color: #ffffff;", "color: white;")],
  ["patch-10-theme.mjs", "frontend/src/components/alps-button.ts", "outline", (t) => t.replace("outline: 2px solid var(--accent-color, #005A9E);", ""), true],
  ["patch-10-theme.mjs", "frontend/src/components/app-header.ts", "logo", (t) => t.replace('<div class="logo">', "")],
  ["patch-10-theme.mjs", "frontend/src/components/app-root.ts", "site.webmanifest", (t) => t.replace("fetch('/site.webmanifest'", "")],
  ["patch-10-theme.mjs", "frontend/src/pages/mailbox-page.ts", "apple-touch-icon", (t) => t.replace("icon: '/apple-touch-icon.png'", "")],
  ["patch-20-paths.mjs", "frontend/src/utils/folders.ts", "encodeURIComponent", (t) => t.replace("encodeURIComponent(encodeURIComponent(name))", "name")],
  ["patch-20-paths.mjs", "frontend/src/utils/fetch-utils.ts", "encodeURIComponent", (t) => t.replace("encodeURIComponent(encodeURIComponent(value))", "value")],
  ["patch-30-sso.mjs", "frontend/src/pages/login-page.ts", "takeLoginNotice", (t) => t.replace("import { takeLoginNotice, type LoginNotice }", "import { type LoginNotice }")],
  ["patch-30-sso.mjs", "frontend/src/pages/login-page.ts", "alps-auth-card", (t) => t.replace("  render() {\n    return html`\n      <alps-auth-card", "  render() {\n    return html`\n      <div")],
  ["patch-30-sso.mjs", "frontend/src/pages/login-page.ts", "shake", (t) => t.replace("@keyframes shake {", "@keyframes wobble {")],
];

describe("a tree that lost an anchor", { skip: skip() }, () => {
  for (const [name, file, needle, mutate, withFocus] of MISSING_ANCHORS) {
    test(`${name} fails naming ${needle} in ${file}`, () => {
      const tree = copyTree(pristine);
      const text = read(tree, file);
      const mutated = mutate(text);
      assert.notEqual(mutated, text, "the mutation must remove something");
      write(tree, file, mutated);

      const result = runPatch(name, tree, writeInputs(withFocus ? FOCUS_INPUTS : FULL_INPUTS));
      assert.equal(result.status, 1, result.stderr);
      assert.ok(result.stderr.includes(file), result.stderr);
      assert.ok(result.stderr.includes(needle), result.stderr);
      assert.match(result.stderr, /found 0/);
    });
  }
});

describe("patch-10-theme.mjs", { skip: skip() }, () => {
  test("maps tokens onto the bundles", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    const themes = read(tree, "frontend/src/store/themes.ts");
    const value = (bundle, key) => bundleValue(themes, bundle, key);

    assert.equal(value("alps-light", "bg-primary"), "#fafafa");
    assert.equal(value("alps-dark", "bg-primary"), "#101010");
    assert.equal(value("alps-light", "bg-secondary"), "rgb(1, 2, 3)");
    assert.equal(value("alps-dark", "bg-secondary"), "rgb(4, 5, 6)");
    assert.equal(value("alps-light", "text-primary"), "#111111");
    assert.equal(value("alps-dark", "text-primary"), "#eeeeee");
    assert.equal(value("alps-light", "text-muted"), "#777777");
    assert.equal(value("alps-dark", "text-muted"), "#777777");
    assert.equal(value("alps-light", "accent-color"), "#0066cc");
    assert.equal(value("alps-dark", "accent-color"), "#66aaff");
    assert.equal(value("alps-light", "bg-selected"), "color-mix(in srgb, #0066cc 14%, #fafafa)");
    assert.equal(value("alps-dark", "accent-hover"), "color-mix(in srgb, #66aaff 80%, #eeeeee)");
    assert.match(themes, /id: 'alps-light',\n    tokens: \{ 'on-accent': '#ffffff' \},/);
    assert.match(themes, /id: 'alps-dark',\n    tokens: \{ 'on-accent': '#000000' \},/);
  });

  test("keeps the Alps value where a token is missing", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    const themes = read(tree, "frontend/src/store/themes.ts");
    const stock = read(pristine, "frontend/src/store/themes.ts");
    for (const bundle of ["alps-light", "alps-dark"]) {
      for (const key of ["border-color", "success", "warning", "error"]) {
        assert.equal(bundleValue(themes, bundle, key), bundleValue(stock, bundle, key), `${bundle} ${key}`);
      }
    }
    assert.doesNotMatch(themes, /'focus'/);
    assert.match(read(tree, "frontend/src/components/alps-button.ts"), /outline: 2px solid var\(--accent-color, #005A9E\)/);
  });

  test("ignores properties outside the contract", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    for (const file of ["store/themes.ts", "index.css", "components/alps-button.ts"]) {
      assert.doesNotMatch(read(tree, `frontend/src/${file}`), /hotpink|--unrelated/);
    }
  });

  test("sets fonts without fetching any", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    const css = read(tree, "frontend/src/index.css");
    assert.match(css, /--font-base: "Test Sans", system-ui, sans-serif;/);
    assert.match(css, /--font-heading: Georgia, serif;/);
    assert.doesNotMatch(css, /@font-face|@import/);
  });

  test("sets the title, theme-color metas and icon", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    const html = read(tree, "frontend/index.html");
    assert.match(html, /<title>Test Mail<\/title>/);
    assert.match(html, /media="\(prefers-color-scheme: light\)" content="#fafafa"/);
    assert.match(html, /media="\(prefers-color-scheme: dark\)" content="#101010"/);
    assert.match(html, /rel="apple-touch-icon" href="\/favicon.svg"/);
    assert.equal(read(tree, "frontend/public/favicon.svg"), ICON_SVG);
    const sprite = read(tree, "frontend/public/assets/icons/sprite.svg");
    assert.match(sprite, /<symbol id="edelweiss" viewBox="0 0 32 32">/);
    assert.match(sprite, /id="site-g"/);
    assert.match(sprite, /url\(#site-g\)/);
    assert.ok(!existsSync(join(tree, "frontend/public/favicon.ico")));
  });

  test("leaves the stock theme and icon when the inputs are empty", () => {
    const { tree } = patched(["patch-10-theme.mjs"], {});
    for (const file of ["store/themes.ts", "index.css"]) {
      assert.equal(read(tree, `frontend/src/${file}`), read(pristine, `frontend/src/${file}`));
    }
    assert.ok(existsSync(join(tree, "frontend/public/favicon.ico")));
    assert.match(read(tree, "frontend/index.html"), /<title>Test Mail<\/title>/);
    assert.doesNotMatch(read(tree, "frontend/index.html"), /theme-color/);
  });

  for (const [label, css] of [
    ["a font that fetches", ":root { --font-body: url(https://fonts.example.test/x.woff2); }"],
    ["a colour that breaks out of the bundle", ":root { --accent: \"red\"; }"],
    ["a light-dark pair with one colour", ":root { --accent: light-dark(red); }"],
  ]) {
    test(`rejects ${label}`, () => {
      const result = runPatch("patch-10-theme.mjs", copyTree(pristine), writeInputs({ "theme.css": css }));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^patch-10-theme: theme\.css: /m);
    });
  }
});

describe("patch-10-theme.mjs optional inputs", { skip: skip() }, () => {
  const OVERRIDES = `
:root {
  --bg: light-dark(#fafafa, #101010);
  --accent: light-dark(#0066cc, #66aaff);
  --alps-bg-tertiary: light-dark(#eeeeee, #222222);
  --alps-accent-hover: light-dark(#003366, #99ccff);
  --alps-success: #008800;
  --alps-accent-fill: light-dark(var(--accent-color), #224488);
  --theme-color: light-dark(#000077, #000066);
}
`;
  const FACE = '@font-face{font-family:"Test Sans";src:url("https://cdn.example.test/a/test.woff2") format("woff2")}';
  const LOGIN = "frontend/src/pages/login-page.ts";

  const withFonts = (css, files) => {
    const inputs = writeInputs({ "theme.css": css });
    mkdirSync(join(inputs, "fonts"));
    for (const file of files) writeFileSync(join(inputs, "fonts", file), file);
    return inputs;
  };

  test("--alps-* replaces a derived value or adds a fill", () => {
    const { tree } = patched(["patch-10-theme.mjs"], { "theme.css": OVERRIDES });
    const themes = read(tree, "frontend/src/store/themes.ts");
    assert.equal(bundleValue(themes, "alps-light", "bg-tertiary"), "#eeeeee");
    assert.equal(bundleValue(themes, "alps-dark", "bg-tertiary"), "#222222");
    assert.equal(bundleValue(themes, "alps-light", "accent-hover"), "#003366");
    assert.equal(bundleValue(themes, "alps-dark", "success"), "#008800");
    assert.match(themes, /id: 'alps-light',\n    tokens: \{ 'accent-fill': 'var\(--accent-color\)' \},/);
    assert.match(themes, /id: 'alps-dark',\n    tokens: \{ 'accent-fill': '#224488' \},/);
  });

  test("--theme-color replaces bg in the metas", () => {
    const { tree } = patched(["patch-10-theme.mjs"], { "theme.css": OVERRIDES });
    const html = read(tree, "frontend/index.html");
    assert.match(html, /media="\(prefers-color-scheme: light\)" content="#000077"/);
    assert.match(html, /media="\(prefers-color-scheme: dark\)" content="#000066"/);
  });

  test("rejects an --alps-* name Alps does not have", () => {
    const inputs = writeInputs({ "theme.css": ":root { --alps-bg-tertairy: red; }" });
    const result = runPatch("patch-10-theme.mjs", copyTree(pristine), inputs);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^patch-10-theme: theme\.css: --alps-bg-tertairy/m);
  });

  test("serves @font-face rules from fonts/", () => {
    const tree = copyTree(pristine);
    const result = runPatch("patch-10-theme.mjs", tree, withFonts(FACE, ["test.woff2", "LICENSE.txt"]));
    assert.equal(result.status, 0, result.stderr);
    const css = read(tree, "frontend/src/index.css");
    assert.match(css, /^@font-face\{font-family:"Test Sans";src:url\("\/fonts\/test\.woff2"\)/);
    assert.doesNotMatch(css, /cdn\.example\.test/);
    assert.equal(read(tree, "frontend/public/fonts/test.woff2"), "test.woff2");
    assert.ok(!existsSync(join(tree, "frontend/public/fonts/LICENSE.txt")));
  });

  test("ignores @font-face rules without fonts/", () => {
    const { tree } = patched(["patch-10-theme.mjs"], { "theme.css": FACE });
    assert.doesNotMatch(read(tree, "frontend/src/index.css"), /@font-face/);
  });

  for (const [label, css, files, message] of [
    ["a rule naming a file fonts/ lacks", FACE, [], /fonts\/test\.woff2: missing/],
    ["fonts/ without a rule", ":root {}", ["test.woff2"], /no @font-face rule/],
    ["a url() it cannot rewrite", '@font-face{src:URL("https://cdn.example.test/a(1).woff2")}', [], /cannot rewrite/],
    [
      "two URLs with one file name",
      '@font-face{src:url("latin/test.woff2")}@font-face{src:url("greek/test.woff2")}',
      ["test.woff2"],
      /two URLs name test\.woff2/,
    ],
  ]) {
    test(`rejects ${label}`, () => {
      const result = runPatch("patch-10-theme.mjs", copyTree(pristine), withFonts(css, files));
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
    });
  }

  test("login_title puts the title on the sign-in card, and the SSO patch still applies", () => {
    const settings = JSON.stringify({ ...SETTINGS, login_title: true });
    const { tree } = patched(["patch-10-theme.mjs", "patch-30-sso.mjs"], { "settings.json": settings });
    assert.match(read(tree, LOGIN), /<alps-auth-card\n        branded\n        title="Test Mail"\n        subtitle=/);
  });

  test("an upper-case URL() is rewritten too", () => {
    const tree = copyTree(pristine);
    const inputs = withFonts('@font-face{src:URL("https://cdn.example.test/test.woff2")}', ["test.woff2"]);
    assert.equal(runPatch("patch-10-theme.mjs", tree, inputs).status, 0);
    assert.doesNotMatch(read(tree, "frontend/src/index.css"), /cdn\.example\.test/);
  });

  test("a login_title that is not true leaves the card alone", () => {
    const settings = JSON.stringify({ ...SETTINGS, login_title: "false" });
    const { tree } = patched(["patch-10-theme.mjs"], { "settings.json": settings });
    assert.equal(read(tree, LOGIN), read(pristine, LOGIN));
  });

  test("login_title fails when the sign-in card is gone", () => {
    const tree = copyTree(pristine);
    write(tree, LOGIN, read(tree, LOGIN).replace("branded\n", "plain\n"));
    const inputs = writeInputs({ "settings.json": JSON.stringify({ ...SETTINGS, login_title: true }) });
    const result = runPatch("patch-10-theme.mjs", tree, inputs);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /login-page\.ts: .*alps-auth-card.*found 0/);
  });

  test("without login_title the sign-in card takes no title", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    assert.doesNotMatch(read(tree, LOGIN), /title="Test Mail"/);
  });
});

describe("patch-20-paths.mjs", { skip: skip() }, () => {
  test("adds a third encoding layer to both encoders", () => {
    const { tree } = patched(["patch-20-paths.mjs"]);
    assert.match(read(tree, "frontend/src/utils/folders.ts"), /encodeURIComponent\(encodeURIComponent\(encodeURIComponent\(name\)\)\)/);
    assert.match(read(tree, "frontend/src/utils/fetch-utils.ts"), /encodeURIComponent\(encodeURIComponent\(encodeURIComponent\(value\)\)\)/);
  });
});

describe("patch-30-sso.mjs", { skip: skip() }, () => {
  const urls = (text) => new Set(text.match(/https?:\/\/[^\s'"`)<>]+/g) ?? []);
  const LOGIN = "frontend/src/pages/login-page.ts";

  test("redirects to single sign-on and keeps the break-glass route", () => {
    const { tree } = patched(["patch-30-sso.mjs"]);
    const text = read(tree, LOGIN);
    assert.match(text, /window\.location\.replace\('\/sso\/start'\)/);
    assert.match(text, /href="\/sso\/start">Sign in again</);
    assert.match(text, /title="Signed out"/);
    assert.match(text, />Back to the portal</);
    assert.match(text, /includes\('\?password'\)/);
  });

  test("adds no URL beyond the portal's", () => {
    const { tree } = patched(["patch-30-sso.mjs"]);
    const added = [...urls(read(tree, LOGIN))].filter((url) => !urls(read(pristine, LOGIN)).has(url));
    assert.deepEqual(added, [SETTINGS.portal_url]);
    assert.doesNotMatch(read(tree, LOGIN), /<script/);
  });

  for (const [label, settings] of [
    ["a missing portal_url", { ...SETTINGS, portal_url: undefined }],
    ["a portal_url that is not https", { ...SETTINGS, portal_url: "http://portal.example.test/" }],
    ["a portal_url that breaks out of its string", { ...SETTINGS, portal_url: "https://x.example.test/'; alert(1); '" }],
  ]) {
    test(`rejects ${label}`, () => {
      const inputs = writeInputs({ "settings.json": JSON.stringify(settings) });
      const result = runPatch("patch-30-sso.mjs", copyTree(pristine), inputs);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /portal_url/);
    });
  }
});


describe("patch-40-plugins.mjs", { skip: skip() }, () => {
  const REGISTRY = "cmd/alps/plugins.go";
  const SPRITE = "frontend/public/assets/icons/sprite.svg";
  const withDmarc = () => addPlugins(writeInputs(FULL_INPUTS), ["dmarc"]);

  test("does nothing without a plugins directory", () => {
    const tree = copyTree(pristine);
    const before = snapshot(tree);
    assert.equal(runPatch("patch-40-plugins.mjs", tree, writeInputs(FULL_INPUTS)).status, 0);
    assert.deepEqual(snapshot(tree), before);
  });

  test("copies the plugin, imports it before gpg and appends its icons", () => {
    const tree = copyTree(pristine);
    const result = runPatch("patch-40-plugins.mjs", tree, withDmarc());
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(tree, "plugins/dmarc/plugin.go")));
    assert.ok(existsSync(join(tree, "plugins/dmarc/frontend/index.ts")));
    assert.match(read(tree, REGISTRY), /_ "github.com\/migadu\/alps\/plugins\/dmarc"\n\t_ "github.com\/migadu\/alps\/plugins\/gpg"\n/);
    const sprite = read(tree, SPRITE);
    assert.equal(sprite.split('<symbol id="dmarc"').length - 1, 1);
    assert.ok(sprite.trimEnd().endsWith("</svg>"));
  });

  test("a second run fails because the plugin is already there", () => {
    const tree = copyTree(pristine);
    const inputs = withDmarc();
    assert.equal(runPatch("patch-40-plugins.mjs", tree, inputs).status, 0);
    const again = runPatch("patch-40-plugins.mjs", tree, inputs);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /^patch-40-plugins: plugins\/dmarc: already exists/m);
  });

  for (const [file, needle, mutate] of [
    [REGISTRY, "plugins/gpg", (t) => t.replace('\t_ "github.com/migadu/alps/plugins/gpg"\n', "")],
    [SPRITE, "</svg>", (t) => t.replace("</svg>", "")],
  ]) {
    test(`fails naming ${needle} in ${file} when the anchor is gone`, () => {
      const tree = copyTree(pristine);
      const text = read(tree, file);
      write(tree, file, mutate(text));
      const result = runPatch("patch-40-plugins.mjs", tree, withDmarc());
      assert.equal(result.status, 1, result.stderr);
      assert.ok(result.stderr.includes(file), result.stderr);
      assert.ok(result.stderr.includes(needle), result.stderr);
      assert.match(result.stderr, /found 0/);
    });
  }

  test("rejects a plugin directory that is not a Go package name", () => {
    const inputs = writeInputs(FULL_INPUTS);
    mkdirSync(join(inputs, "plugins/Bad-Name"), { recursive: true });
    writeFileSync(join(inputs, "plugins/Bad-Name/plugin.go"), "package x\n");
    const result = runPatch("patch-40-plugins.mjs", copyTree(pristine), inputs);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Bad-Name/);
  });
});

const APP_HEADER = "frontend/src/components/app-header.ts";
const ALPS_HEADER = "frontend/src/components/alps-header.ts";
const AUTH_CARD = "frontend/src/components/alps-auth-card.ts";
const LOGIN_PAGE = "frontend/src/pages/login-page.ts";
const SUITE_CONFIG = "frontend/src/components/suite-config.ts";
const suiteSettings = (extra = {}) => ({ "settings.json": JSON.stringify({ ...SETTINGS, suite: SUITE, ...extra }) });
const suiteConfig = (tree) => JSON.parse(read(tree, SUITE_CONFIG).match(/export const SUITE = (\{[\s\S]*\});/)[1]);

describe("patch-10-theme.mjs with a suite", { skip: skip() }, () => {
  const PATCH = ["patch-10-theme.mjs"];

  test("lists Home first, keeps the apps' order and marks the app named like the title", () => {
    const { tree } = patched(PATCH, suiteSettings());
    const config = suiteConfig(tree);
    assert.equal(config.name, "Example Suite");
    assert.equal(config.url, SUITE.url);
    assert.equal(config.label, "Test Mail");
    assert.deepEqual(config.links.map((link) => [link.name, link.current]), [["Home", false], ["Docs", false], ["Test Mail", true]]);
  });

  test("labels the switcher Apps when no app is named like the title", () => {
    const { tree } = patched(PATCH, suiteSettings({ title: "Elsewhere" }));
    assert.equal(suiteConfig(tree).label, "Apps");
  });

  test("puts the suite bar in the header's logo slot, on every width", () => {
    const { tree } = patched(PATCH, suiteSettings());
    const header = read(tree, APP_HEADER);
    assert.match(header, /<alps-suite-bar crowded><\/alps-suite-bar>\s*\$\{!this\.isMobile/);
    assert.doesNotMatch(header, /<div class="logo"/);
    assert.match(read(tree, ALPS_HEADER), /`, suiteHeaderStyles\];/);
    assert.match(read(tree, "frontend/src/components/suite-header-styles.ts"), /height: calc\(3\.5rem \+ 1px\);/);
    assert.ok(existsSync(join(tree, "frontend/src/components/alps-suite-bar.ts")));
  });

  test("puts the suite bar above the sign-in card", () => {
    const { tree } = patched(PATCH, suiteSettings());
    assert.match(read(tree, AUTH_CARD), /<header class="suite-header"><alps-suite-bar><\/alps-suite-bar><\/header>/);
    assert.match(read(tree, LOGIN_PAGE), /title="Test Mail"/);
  });

  test("names the suite in the tab title and the title in the noscript text", () => {
    const { tree } = patched(PATCH, suiteSettings());
    const html = read(tree, "frontend/index.html");
    assert.match(html, /<title>Test Mail - Example Suite<\/title>/);
    assert.match(html, /Test Mail requires JavaScript/);
    assert.doesNotMatch(html, /Alps Webmail/);
  });

  test("leaves the header, the card and the page text alone without a suite", () => {
    const { tree } = patched(PATCH, { "settings.json": JSON.stringify({ ...SETTINGS, suite: null, fonts: [] }) });
    for (const file of [ALPS_HEADER, AUTH_CARD, LOGIN_PAGE]) assert.equal(read(tree, file), read(pristine, file));
    assert.match(read(tree, "frontend/index.html"), /Alps Webmail requires JavaScript/);
    assert.ok(!existsSync(join(tree, SUITE_CONFIG)));
    assert.ok(!existsSync(join(tree, "frontend/public/fonts")));
  });

  test("fails cleanly when run twice", () => {
    const { tree, inputsDir } = patched(PATCH, suiteSettings());
    const again = runPatch(PATCH[0], tree, inputsDir);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /expected exactly one match|file not found/);
  });

  for (const [file, mutate] of [
    [APP_HEADER, (t) => t.replace("${renderLogo()}", "")],
    [ALPS_HEADER, (t) => t.replace('::slotted([slot="center"])', "::slotted(.center)")],
    [AUTH_CARD, (t) => t.replace('<div class="card">', '<div class="panel">')],
    ["frontend/index.html", (t) => t.replace("Alps Webmail requires", "Webmail requires")],
  ]) {
    test(`fails when ${file} lost an anchor`, () => {
      const tree = copyTree(pristine);
      const text = read(tree, file);
      assert.notEqual(mutate(text), text);
      write(tree, file, mutate(text));
      const result = runPatch(PATCH[0], tree, writeInputs(suiteSettings()));
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(file), result.stderr);
    });
  }

  for (const [label, suite] of [
    ["a script URL", { ...SUITE, url: "javascript:alert(1)" }],
    ["a protocol-relative app URL", { ...SUITE, apps: [{ name: "Docs", url: "//evil.example.test/" }] }],
    ["a missing name", { ...SUITE, name: "" }],
  ]) {
    test(`rejects ${label}`, () => {
      const result = runPatch(PATCH[0], copyTree(pristine), writeInputs(suiteSettings({ suite })));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^patch-10-theme: settings\.json: suite/m);
    });
  }
});

describe("patch-10-theme.mjs with fonts in the settings", { skip: skip() }, () => {
  const FONT = { family: "Test Mono", weight: 700, file: "test-mono-700.woff2", woff2_base64: Buffer.from([0, 255, 128, 7]).toString("base64") };
  const settings = (font) => ({ "settings.json": JSON.stringify({ ...SETTINGS, fonts: [font] }) });

  test("decodes each font into public/fonts and declares it with font-display swap", () => {
    const { tree } = patched(["patch-10-theme.mjs"], settings(FONT));
    assert.deepEqual([...readFileSync(join(tree, "frontend/public/fonts", FONT.file))], [0, 255, 128, 7]);
    assert.match(
      read(tree, "frontend/src/index.css"),
      /^@font-face \{ font-family: "Test Mono"; font-weight: 700; font-display: swap; src: url\("\/fonts\/test-mono-700\.woff2"\) format\("woff2"\); \}\n/,
    );
  });

  for (const [label, font] of [
    ["a family that breaks out of the rule", { ...FONT, family: 'x"; } body {' }],
    ["a file outside fonts/", { ...FONT, file: "../x.woff2" }],
    ["a weight that is not a number", { ...FONT, weight: "700; }" }],
  ]) {
    test(`rejects ${label}`, () => {
      const result = runPatch("patch-10-theme.mjs", copyTree(pristine), writeInputs(settings(font)));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^patch-10-theme: settings\.json: fonts/m);
    });
  }
});

// Every literal white left in the sources, which must each sit on a fill that is not the accent.
const WHITE_ON_OTHER_FILLS = {
  "frontend/src/components/alps-avatar.ts": 1,
  "frontend/src/components/message-reader.ts": 1,
  "frontend/src/components/ui-modal.ts": 1,
  "frontend/src/components/user-profile-menu.ts": 1,
  "plugins/caldav/frontend/calendar-mini-month.ts": 1,
  "plugins/caldav/frontend/calendar-month-view.ts": 1,
  "plugins/caldav/frontend/calendar-time-grid.ts": 2,
};

const whiteText = (tree) => {
  const found = {};
  for (const root of ["frontend/src", "plugins"]) {
    for (const file of readdirSync(join(tree, root), { recursive: true })) {
      if (!file.endsWith(".ts") && !file.endsWith(".css")) continue;
      const path = `${root}/${file}`;
      const count = read(tree, path).match(/(?<![-\w])color:\s*(#fff(fff)?|white)\b/g)?.length ?? 0;
      if (count > 0) found[path] = count;
    }
  }
  return found;
};

describe("text on the accent", { skip: skip() }, () => {
  test("takes --on-accent wherever the fill is the accent", () => {
    const { tree } = patched(["patch-10-theme.mjs"]);
    assert.deepEqual(whiteText(tree), WHITE_ON_OTHER_FILLS);
    assert.match(read(tree, "plugins/caldav/frontend/calendar-time-grid.ts"), /\.time-event \{[^}]*background-color: var\(--accent-fill, #2563eb\);\s*color: var\(--on-accent, #ffffff\);/);
  });

  test("is left white when the theme names no on-accent", () => {
    const { tree } = patched(["patch-10-theme.mjs"], {});
    assert.deepEqual(whiteText(tree), whiteText(pristine));
  });
});

describe("patch-30-sso.mjs with a suite", { skip: skip() }, () => {
  const PATCHES_10_30 = ["patch-10-theme.mjs", "patch-30-sso.mjs"];

  test("a deliberate sign-out goes to the suite's sign-out", () => {
    const { tree } = patched(PATCHES_10_30, suiteSettings());
    const header = read(tree, ALPS_HEADER);
    assert.match(header, /takeLoginNotice\(\);\s*window\.location\.replace\("https:\/\/portal\.example\.test\/#\/sign-out"\);/);
    assert.doesNotMatch(header, /window\.location\.hash = '#\/login'/);
  });

  test("an idle sign-out keeps the card, with the reason and the way back", () => {
    const { tree } = patched(PATCHES_10_30, suiteSettings({ suite: { ...SUITE, url: "https://home.example.test/" } }));
    const login = read(tree, LOGIN_PAGE);
    assert.match(login, /title="Signed out"\s+subtitle=\$\{this\.i18nStore\?\.t\(`login\.\$\{this\.notice\}`\)/);
    assert.match(login, /href="\/sso\/start">Sign in again</);
    assert.match(login, /const SSO_PORTAL_URL = "https:\/\/home\.example\.test\/";/);
    assert.match(login, /'inactivitySignedOut'/);
  });

  test("without a suite the header keeps its own sign-out", () => {
    const { tree } = patched(["patch-30-sso.mjs"]);
    assert.equal(read(tree, ALPS_HEADER), read(pristine, ALPS_HEADER));
  });
});
