const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'none'; frame-ancestors 'none'; form-action 'none'",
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

function page(statusCode, title, message, links, cookies = []) {
  const anchors = links.map(([href, label]) => `<a href="${escapeHtml(href)}">${label}</a>`).join("\n");
  const body = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${message}</p>
<p>
${anchors}
</p>
</main>
</body>
</html>
`;
  return { statusCode, headers: { ...SECURITY_HEADERS, ...HTML_HEADERS }, cookies, body };
}

export function failurePage(statusCode, portalUrl) {
  return page(
    statusCode,
    "Sign-in did not complete",
    "Something went wrong while signing you in to mail.",
    [
      ["/sso/start", "Try again"],
      [portalUrl, "Back to the portal"],
    ],
    [CLEARED_FLOW_COOKIE],
  );
}

export function notFoundPage(portalUrl) {
  return page(404, "Page not found", "There is nothing at this address.", [[portalUrl, "Back to the portal"]]);
}
