import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  alpsResponse,
  callback,
  challengeOf,
  createWorld,
  ENV,
  FLOW_STATE,
  FLOW_VERIFIER,
  idToken,
  NOW,
  PASSWORD,
  request,
  SECRET,
  tokenResponse,
} from "./world.mjs";

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=63072000; includeSubDomains; preload",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const styleOf = (body) => body.match(/<style>([\s\S]*?)<\/style>/)[1];
const csp = (body) =>
  `default-src 'none'; style-src 'sha256-${createHash("sha256").update(styleOf(body)).digest("base64")}'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'`;
const CLEARED = "sso_flow=; HttpOnly; Secure; SameSite=Lax; Path=/sso; Max-Age=0";

function assertHardened(response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(response.headers[name], value, name);
  }
  if (response.headers["content-type"]?.startsWith("text/html")) {
    assert.equal(response.headers["content-security-policy"], csp(response.body));
    assert.equal(response.body.split("<style").length, 2);
    assert.doesNotMatch(response.body, /<script|style=/);
  }
}

test("start sets the flow cookie and redirects to authorize with S256 PKCE", async () => {
  const world = createWorld();
  const response = await world.handler(request("/sso/start"));
  assert.equal(response.statusCode, 302);
  assert.deepEqual(response.cookies, [
    `sso_flow=${FLOW_STATE}.${FLOW_VERIFIER}; HttpOnly; Secure; SameSite=Lax; Path=/sso; Max-Age=600`,
  ]);
  const location = new URL(response.headers.location);
  assert.equal(location.origin + location.pathname, "https://auth.example.test/oauth2/authorize");
  assert.deepEqual(Object.fromEntries(location.searchParams), {
    response_type: "code",
    client_id: ENV.CLIENT_ID,
    redirect_uri: "https://mail.example.test/sso/callback",
    scope: "openid",
    state: FLOW_STATE,
    code_challenge: challengeOf(FLOW_VERIFIER),
    code_challenge_method: "S256",
  });
  assertHardened(response);
});

test("start draws 32 bytes for the state and 32 for the verifier", async () => {
  const sizes = [];
  const world = createWorld({ random: (size) => (sizes.push(size), Buffer.alloc(size, 1)) });
  await world.handler(request("/sso/start"));
  assert.deepEqual(sizes, [32, 32]);
});

test("callback signs in and relays every cookie unchanged", async () => {
  const cookies = ["session=abc; Path=/; HttpOnly; Secure", "login-token=xyz; Path=/; Max-Age=100; SameSite=Strict"];
  const world = createWorld({ alps: () => alpsResponse({ cookies }) });
  const response = await world.handler(callback());

  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, "/");
  assert.deepEqual(response.cookies, [...cookies, CLEARED]);
  assertHardened(response);

  const [token, login] = world.fetches;
  assert.equal(token.url, "https://auth.example.test/oauth2/token");
  assert.equal(token.init.method, "POST");
  assert.equal(token.init.headers["content-type"], "application/x-www-form-urlencoded");
  assert.equal(token.init.headers.authorization, `Basic ${Buffer.from(`${ENV.CLIENT_ID}:${SECRET}`).toString("base64")}`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(token.init.body)), {
    grant_type: "authorization_code",
    code: "the-code",
    redirect_uri: "https://mail.example.test/sso/callback",
    code_verifier: FLOW_VERIFIER,
  });
  assert.ok(token.init.signal instanceof AbortSignal);

  assert.deepEqual(world.describeCalls, [{ UserPoolId: ENV.USER_POOL_ID, ClientId: ENV.CLIENT_ID }]);
  assert.deepEqual(world.ssmCalls, [{ Name: "/example/mail/ada", WithDecryption: true }]);

  assert.equal(login.url, ENV.ALPS_LOGIN_URL);
  assert.equal(login.init.method, "POST");
  assert.equal(login.init.redirect, "manual");
  assert.equal(login.init.headers["content-type"], "application/json");
  assert.equal(login.init.headers.origin, "https://mail.example.test");
  assert.deepEqual(JSON.parse(login.init.body), { username: "ada@example.test", password: PASSWORD, "remember-me": "on" });
  assert.ok(login.init.signal instanceof AbortSignal);
});

test("callback sends a person who needs a second factor to the webauthn step", async () => {
  const world = createWorld({ alps: () => alpsResponse({ body: { requires_2fa: true }, cookies: ["pending=1; Path=/"] }) });
  const response = await world.handler(callback());
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, "/#/login/webauthn");
  assert.deepEqual(response.cookies, ["pending=1; Path=/", CLEARED]);
});

test("callback sends a non-JSON success body to the inbox", async () => {
  const world = createWorld({ alps: () => new Response("ok", { status: 200, headers: { "set-cookie": "s=1" } }) });
  const response = await world.handler(callback());
  assert.equal(response.headers.location, "/");
  assert.deepEqual(response.cookies, ["s=1", CLEARED]);
});

test("the secret is cached across sign-ins", async () => {
  const world = createWorld();
  await world.handler(callback());
  await world.handler(callback());
  assert.equal(world.describeCalls.length, 1);
});

test("a 401 from the token endpoint drops the secret and retries once", async () => {
  const world = createWorld({ tokenResponses: [() => tokenResponse({ status: 401 }), () => tokenResponse()] });
  const response = await world.handler(callback());
  assert.equal(response.headers.location, "/");
  assert.equal(world.describeCalls.length, 2);
  assert.equal(world.fetches.filter((call) => call.url.endsWith("/oauth2/token")).length, 2);
});

test("a second 401 from the token endpoint fails", async () => {
  const world = createWorld({ tokenResponses: [() => tokenResponse({ status: 401 })] });
  const response = await world.handler(callback());
  assert.match(response.body, /Sign-in did not complete/);
  assert.equal(world.describeCalls.length, 2);
  assert.equal(world.fetches.filter((call) => call.url.endsWith("/oauth2/token")).length, 2);
});

test("the failure page is a static gate card that links back", async () => {
  const world = createWorld();
  const response = await world.handler(callback({ error: "access_denied" }));
  assert.equal(response.headers["content-type"], "text/html; charset=utf-8");
  assert.match(response.body, /<meta name="color-scheme" content="light dark">/);
  assert.match(response.body, /<title>Sign-in did not complete<\/title>/);
  assert.match(response.body, /<h1>Sign-in did not complete<\/h1>/);
  assert.match(response.body, /<section class="gate">/);
  assert.match(response.body, /<a class="button primary" href="\/sso\/start">Try again<\/a>/);
  assert.match(response.body, /<a class="note-link" href="https:\/\/example\.test\/">Back to the portal<\/a>/);
  assert.doesNotMatch(response.body, /suite-bar"|@font-face|access_denied/);
});

const BRAND = {
  title: "Mail",
  suite: {
    name: "Example <Suite>",
    url: "https://example.test/",
    apps: [
      { name: "Docs", url: "https://docs.example.test/?a=1&b=2" },
      { name: "Mail", url: "https://mail.example.test/" },
    ],
  },
  suite_css: "/* suite-kit 1 */\r\n.suite-bar { height: calc(var(--bar) + 1px); }\r\n",
  theme_css: ":root {\r\n  --accent: #0f7a3a;\r\n}\r\n",
  fonts: [{ family: "Example Mono", weight: 700, file: "example-mono-700.woff2" }],
};

for (const [label, event] of [
  ["failure", () => callback({ error: "x" })],
  ["not-found", () => request("/sso/other")],
]) {
  test(`the ${label} page wears the suite bar, the theme and the fonts`, async () => {
    const response = await createWorld({ brand: BRAND }).handler(event());
    assertHardened(response);
    const { body } = response;
    assert.match(body, /<title>[^<]+ - Example &#60;Suite&#62;<\/title>/);
    assert.match(body, /<header class="suite-bar">/);
    assert.match(body, /<img class="suite-mark" src="\/favicon\.svg" alt="" width="28" height="28">/);
    assert.match(body, /<a class="suite-home" href="https:\/\/example\.test\/">/);
    assert.doesNotMatch(body, /navlink|<details|<nav|suite-switch/, "a gate page's bar has the home link only");
    const css = styleOf(body);
    assert.ok(css.includes("/* suite-kit 1 */\n.suite-bar { height: calc(var(--bar) + 1px); }\n"), "the kit is served as given");
    assert.ok(css.indexOf("/* suite-kit 1 */") < css.indexOf("--font-body"), "the kit comes before the page's rules");
    assert.ok(css.indexOf("--font-body") < css.indexOf("--accent: #0f7a3a;"), "the theme comes last");
    assert.match(styleOf(body), /@font-face \{ font-family: "Example Mono"; font-weight: 700; font-display: swap; src: url\("\/fonts\/example-mono-700\.woff2"\)/);
    assert.match(styleOf(body), /--accent: #0f7a3a;/);
    assert.doesNotMatch(styleOf(body), /\r/);
  });
}

test("a deployment without the kit gets the page's own card rules", async () => {
  const response = await createWorld().handler(callback({ error: "x" }));
  assertHardened(response);
  assert.match(styleOf(response.body), /\.gate-body \{ padding: var\(--space-4\); \}/);
  assert.doesNotMatch(styleOf(response.body), /suite-kit/);
});

const timeout = (target) => (url) => (url === target ? new DOMException("timed out", "TimeoutError") : undefined);
const tokenOf = (overrides) => ({ tokenResponses: [() => tokenResponse({ token: idToken(overrides) })] });

const FAILURES = {
  oauth_error: { event: () => callback({ error: "access_denied", state: FLOW_STATE }), code: "oauth_error" },
  missing_code: { event: () => callback({ state: FLOW_STATE }), code: "bad_request" },
  missing_state: { event: () => callback({ code: "c" }), code: "bad_request" },
  state_mismatch: {
    event: () => callback({ code: "c", state: Buffer.alloc(32, 9).toString("base64url") }),
    code: "state_mismatch",
  },
  short_state: { event: () => callback({ code: "c", state: "x" }), code: "state_mismatch" },
  missing_cookie: { event: () => callback(undefined, []), code: "state_mismatch" },
  malformed_cookie: { event: () => callback(undefined, ["sso_flow=nodot"]), code: "state_mismatch" },
  token_error: { world: { tokenResponses: [() => tokenResponse({ status: 400 })] }, code: "token_exchange" },
  token_timeout: { world: { fetchError: timeout("https://auth.example.test/oauth2/token") }, code: "token_exchange" },
  bad_issuer: { world: tokenOf({ iss: "https://evil.test" }), code: "bad_token" },
  bad_audience: { world: tokenOf({ aud: "other" }), code: "bad_token" },
  expired: { world: tokenOf({ exp: NOW / 1000 - 1 }), code: "bad_token" },
  garbage_token: { world: { tokenResponses: [() => tokenResponse({ token: "not-a-jwt" })] }, code: "bad_token" },
  bad_handle: { world: tokenOf({ "cognito:username": "../root" }), code: "bad_token" },
  uppercase_handle: { world: tokenOf({ "cognito:username": "Ada" }), code: "bad_token" },
  no_password: { world: { parameters: {} }, code: "no_password" },
  alps_401: { world: { alps: () => alpsResponse({ status: 401, body: { error: "Failed to login" }, cookies: [] }) }, code: "alps_login" },
  alps_429: { world: { alps: () => alpsResponse({ status: 429, body: { error: "slow down" }, cookies: [] }) }, code: "alps_login" },
  alps_500: { world: { alps: () => alpsResponse({ status: 500, body: {}, cookies: [] }) }, code: "alps_login" },
  alps_redirect: { world: { alps: () => new Response(null, { status: 302, headers: { location: "/x" } }) }, code: "alps_login" },
  alps_timeout: { world: { fetchError: timeout(ENV.ALPS_LOGIN_URL) }, code: "alps_login" },
};

for (const [name, failure] of Object.entries(FAILURES)) {
  test(`failure: ${name} shows the failure page, logs only a code and never answers 403`, async () => {
    const world = createWorld(failure.world);
    const response = await world.handler(failure.event ? failure.event() : callback());

    assert.notEqual(response.statusCode, 403);
    assert.equal(response.statusCode >= 400 && response.statusCode < 600, true);
    assert.match(response.body, /Sign-in did not complete/);
    assert.equal(response.headers.location, undefined);
    assert.deepEqual(response.cookies, [CLEARED]);
    assertHardened(response);
    assert.deepEqual(world.logs.map((line) => JSON.parse(line)), [{ code: failure.code }]);

    const everything = JSON.stringify([response, world.logs]);
    for (const secret of [PASSWORD, SECRET, "the-code"]) {
      assert.equal(everything.includes(secret), false);
    }
  });
}

test("a state mismatch never reaches the token endpoint", async () => {
  const world = createWorld();
  await world.handler(callback({ code: "c", state: "other" }));
  assert.equal(world.fetches.length, 0);
});

test("an SSM failure other than a missing parameter is its own code", async () => {
  const world = createWorld();
  world.ssm.GetParameter = async () => {
    throw new Error("boom");
  };
  const response = await world.handler(callback());
  assert.match(response.body, /Sign-in did not complete/);
  assert.deepEqual(world.logs.map((line) => JSON.parse(line)), [{ code: "password_read" }]);
});

const NOT_FOUND = [
  ["GET", "/sso"],
  ["GET", "/sso/"],
  ["GET", "/sso/other"],
  ["GET", "/sso/start/extra"],
  ["POST", "/sso/start"],
  ["POST", "/sso/callback"],
  ["HEAD", "/sso/callback"],
  ["DELETE", "/sso/anything"],
];

for (const [method, path] of NOT_FOUND) {
  test(`${method} ${path} is a 404 page`, async () => {
    const world = createWorld();
    const response = await world.handler(request(path, { method }));
    assert.equal(response.statusCode, 404);
    assert.match(response.body, /<h1>/);
    assertHardened(response);
    assert.equal(world.fetches.length, 0);
  });
}

test("the password never appears in the happy-path response or log", async () => {
  const world = createWorld();
  const response = await world.handler(callback());
  assert.equal(JSON.stringify([response, world.logs]).includes(PASSWORD), false);
});

test("the portal link is escaped", async () => {
  const world = createWorld({ env: { ...ENV, PORTAL_URL: 'https://example.test/"><script>' } });
  const response = await world.handler(callback({ error: "x" }));
  assert.doesNotMatch(response.body, /<script\b/i);
});
