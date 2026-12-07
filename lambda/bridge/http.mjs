import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const STYLESHEET = readFileSync(new URL("./page.css", import.meta.url), "utf8");

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export const FLOW_COOKIE = "sso_flow";
const FLOW_ATTRIBUTES = "HttpOnly; Secure; SameSite=Lax; Path=/sso";

export function flowCookie(state, verifier) {
  return `${FLOW_COOKIE}=${state}.${verifier}; ${FLOW_ATTRIBUTES}; Max-Age=600`;
}

export const CLEARED_FLOW_COOKIE = `${FLOW_COOKIE}=; ${FLOW_ATTRIBUTES}; Max-Age=0`;

export function readFlowCookie(cookies) {
  const prefix = `${FLOW_COOKIE}=`;
  const value = (cookies ?? []).find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
  const dot = value?.indexOf(".") ?? -1;
  if (dot < 1 || dot === value.length - 1) {
    return undefined;
  }
  return { state: value.slice(0, dot), verifier: value.slice(dot + 1) };
}

export function redirect(location, cookies = []) {
  return { statusCode: 302, headers: { ...SECURITY_HEADERS, location }, cookies };
}

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// The fonts and the icon are the webmail's own, served by Alps on this host.
const fontFace = ({ family, weight, file }) =>
  `@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url("/fonts/${file}") format("woff2"); }`;

// The theme comes last so its tokens win. The HTML parser turns CRLF into LF, so
// the text is normalized before it is hashed.
const styleText = (themeCss, fonts) =>
  `\n${[...fonts.map(fontFace), STYLESHEET, themeCss ?? ""].join("\n")}\n`.replace(/\r\n?/g, "\n");

const htmlHeaders = (style) => ({
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": `default-src 'none'; style-src 'sha256-${createHash("sha256").update(style).digest("base64")}'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'`,
});

const suiteLink = (className, { name, url, current }) =>
  `<li><a class="${className}" href="${escapeHtml(url)}"${current ? ' aria-current="true"' : ""}><span>${escapeHtml(name)}</span></a></li>`;

function suiteBar(suite, title) {
  if (!suite) {
    return "";
  }
  const links = [
    { name: "Home", url: suite.url },
    ...(suite.apps ?? []).map((app) => ({ ...app, current: app.name === title })),
  ];
  const list = (className) => links.map((link) => suiteLink(className, link)).join("\n");
  const label = links.some((link) => link.current) ? title : "Apps";
  return `<header class="suite-bar">
<a class="suite-home" href="${escapeHtml(suite.url)}"><img class="suite-mark" src="/favicon.svg" alt="" width="28" height="28"><span class="suite-name">${escapeHtml(suite.name)}</span></a>
<nav class="suite-switcher" aria-label="Switch app">
<ul class="suite-links">
${list("navlink")}
</ul>
<details class="suite-menu">
<summary><span class="menu-text">${escapeHtml(label)}</span></summary>
<ul class="menu-list">
${list("menu-item")}
</ul>
</details>
</nav>
</header>
`;
}

const documentOf = ({ heading, message, action, note }, { title, suite, style, bar }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${suite ? `${heading} - ${escapeHtml(suite.name)}` : heading}</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<style>${style}</style>
</head>
<body>
${bar}<main>
<section class="gate">
<p class="service">${escapeHtml(title)}</p>
<h1>${heading}</h1>
<p class="lede">${message}</p>
<a class="button primary" href="${escapeHtml(action[0])}">${action[1]}</a>
${note ? `<p class="gate-note"><a class="note-link" href="${escapeHtml(note[0])}">${note[1]}</a></p>\n` : ""}</section>
</main>
</body>
</html>
`;

// The bridge's two pages, dressed once from brand.json.
export function createPages({ title = "Mail", suite = null, theme_css: themeCss, fonts = [] }, portalUrl) {
  const style = styleText(themeCss, fonts);
  const frame = { title, suite, style, bar: suiteBar(suite, title) };
  const headers = { ...SECURITY_HEADERS, ...htmlHeaders(style) };
  const page = (statusCode, content, cookies = []) => ({
    statusCode,
    headers,
    cookies,
    body: documentOf(content, frame),
  });
  const portal = [portalUrl, "Back to the portal"];

  return {
    failure: (statusCode) =>
      page(
        statusCode,
        {
          heading: "Sign-in did not complete",
          message: "Something went wrong while signing you in to mail.",
          action: ["/sso/start", "Try again"],
          note: portal,
        },
        [CLEARED_FLOW_COOKIE],
      ),
    notFound: () => page(404, { heading: "Page not found", message: "There is nothing at this address.", action: portal }),
  };
}
