import { createHash } from "node:crypto";

import { createHandler } from "../bridge/handler.mjs";

export const ENV = {
  HOST: "mail.example.test",
  ALPS_LOGIN_URL: "https://mail.example.test/session",
  AUTH_HOST: "auth.example.test",
  ISSUER: "https://cognito-idp.ca-central-1.amazonaws.com/ca-central-1_Example1",
  CLIENT_ID: "exampleclientid",
  USER_POOL_ID: "ca-central-1_Example1",
  PASSWORD_PARAMETER_PREFIX: "/example/mail",
  PORTAL_URL: "https://example.test/",
  MAIL_DOMAIN: "example.test",
};

export const PASSWORD = "hunter2-correct-horse";
export const SECRET = "client-secret-value";
export const NOW = 1_800_000_000_000;

const b64url = (value) => Buffer.from(value).toString("base64url");

export function idToken(overrides = {}) {
  const claims = {
    iss: ENV.ISSUER,
    aud: ENV.CLIENT_ID,
    exp: NOW / 1000 + 300,
    "cognito:username": "ada",
    ...overrides,
  };
  return `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify(claims))}.${b64url("signature")}`;
}

export function alpsResponse({ status = 200, body = { ok: "true" }, cookies = ["session=abc; Path=/; HttpOnly"] } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export function tokenResponse({ status = 200, token = idToken() } = {}) {
  const body = status === 200 ? { id_token: token } : { error: "invalid_client" };
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function createWorld(overrides = {}) {
  const world = {
    fetches: [],
    logs: [],
    ssmCalls: [],
    describeCalls: [],
    tokenResponses: [() => tokenResponse()],
    alps: () => alpsResponse(),
    secret: SECRET,
    parameters: { "/example/mail/ada": PASSWORD },
    fetchError: undefined,
    env: ENV,
    ...overrides,
  };
  world.fetch = async (url, init) => {
    world.fetches.push({ url, init });
    const error = world.fetchError?.(url);
    if (error) {
      throw error;
    }
    if (url === `https://${ENV.AUTH_HOST}/oauth2/token`) {
      const next = world.tokenResponses.length > 1 ? world.tokenResponses.shift() : world.tokenResponses[0];
      return next();
    }
    return world.alps();
  };
  world.ssm = {
    GetParameter: async (input) => {
      world.ssmCalls.push(input);
      if (!(input.Name in world.parameters)) {
        throw Object.assign(new Error("not found"), { name: "ParameterNotFound" });
      }
      return { Parameter: { Value: world.parameters[input.Name] } };
    },
  };
  world.cognito = {
    DescribeUserPoolClient: async (input) => {
      world.describeCalls.push(input);
      return { UserPoolClient: { ClientSecret: world.secret } };
    },
  };
  world.random = world.random ?? ((size) => Buffer.alloc(size, 7));
  world.handler = createHandler({
    fetch: world.fetch,
    ssm: world.ssm,
    cognito: world.cognito,
    now: () => NOW,
    random: world.random,
    env: world.env,
    brand: world.brand,
    log: (line) => world.logs.push(line),
  });
  return world;
}

export function request(path, { method = "GET", query = {}, cookies = [] } = {}) {
  return {
    rawPath: path,
    rawQueryString: new URLSearchParams(query).toString(),
    queryStringParameters: Object.keys(query).length ? query : undefined,
    cookies: cookies.length ? cookies : undefined,
    headers: {},
    requestContext: { http: { method } },
  };
}

export const FLOW_STATE = Buffer.alloc(32, 7).toString("base64url");
export const FLOW_VERIFIER = Buffer.alloc(32, 7).toString("base64url");
export const FLOW_COOKIE = `sso_flow=${FLOW_STATE}.${FLOW_VERIFIER}`;

export function callback(query = { code: "the-code", state: FLOW_STATE }, cookies = [FLOW_COOKIE]) {
  return request("/sso/callback", { query, cookies });
}

export const challengeOf = (verifier) => createHash("sha256").update(verifier).digest("base64url");
