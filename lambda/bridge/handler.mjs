import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

import { CLEARED_FLOW_COOKIE, createPages, flowCookie, readFlowCookie, redirect } from "./http.mjs";

const HANDLE = /^[a-z][a-z0-9-]{0,30}$/;
const TIMEOUT_MS = 10_000;

class Failure extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const base64url = (bytes) => Buffer.from(bytes).toString("base64url");

function sameText(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function decodeClaims(token) {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch {
    throw new Failure("bad_token");
  }
}

function handleFrom(claims, env, nowSeconds) {
  const handle = claims?.["cognito:username"];
  const valid =
    claims?.iss === env.ISSUER &&
    claims.aud === env.CLIENT_ID &&
    typeof claims.exp === "number" &&
    claims.exp > nowSeconds &&
    typeof handle === "string" &&
    HANDLE.test(handle);
  if (!valid) {
    throw new Failure("bad_token");
  }
  return handle;
}

export function createHandler({ fetch, ssm, cognito, now, random, env, brand = {}, log = console.log }) {
  const pages = createPages(brand, env.PORTAL_URL);
  const callbackUri = `https://${env.HOST}/sso/callback`;
  let secret;

  function clientSecret() {
    secret ??= cognito
      .DescribeUserPoolClient({ UserPoolId: env.USER_POOL_ID, ClientId: env.CLIENT_ID })
      .then((result) => result.UserPoolClient.ClientSecret)
      .catch((error) => {
        secret = undefined;
        throw error;
      });
    return secret;
  }

  function start() {
    const state = base64url(random(32));
    const verifier = base64url(random(32));
    const query = new URLSearchParams({
      response_type: "code",
      client_id: env.CLIENT_ID,
      redirect_uri: callbackUri,
      scope: "openid",
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    return redirect(`https://${env.AUTH_HOST}/oauth2/authorize?${query}`, [flowCookie(state, verifier)]);
  }

  async function postToken(code, verifier) {
    const credentials = Buffer.from(`${env.CLIENT_ID}:${await clientSecret()}`).toString("base64");
    return fetch(`https://${env.AUTH_HOST}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${credentials}` },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackUri,
        code_verifier: verifier,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  async function exchangeCode(code, verifier) {
    try {
      let response = await postToken(code, verifier);
      if (response.status === 401) {
        secret = undefined;
        response = await postToken(code, verifier);
      }
      if (!response.ok) {
        throw new Failure("token_exchange", 502);
      }
      return (await response.json()).id_token;
    } catch (error) {
      throw error instanceof Failure ? error : new Failure("token_exchange", 502);
    }
  }

  async function readPassword(handle) {
    try {
      const result = await ssm.GetParameter({ Name: `${env.PASSWORD_PARAMETER_PREFIX}/${handle}`, WithDecryption: true });
      return result.Parameter.Value;
    } catch (error) {
      throw new Failure(error?.name === "ParameterNotFound" ? "no_password" : "password_read", 502);
    }
  }

  async function signIn(handle, password) {
    let response;
    try {
      response = await fetch(env.ALPS_LOGIN_URL, {
        method: "POST",
        headers: { "content-type": "application/json", origin: `https://${env.HOST}` },
        body: JSON.stringify({ username: `${handle}@${env.MAIL_DOMAIN}`, password, "remember-me": "on" }),
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Failure("alps_login", 502);
    }
    if (response.status < 200 || response.status > 299) {
      throw new Failure("alps_login", 502);
    }
    const body = await response.text().catch(() => "");
    let requires2fa = false;
    try {
      requires2fa = JSON.parse(body).requires_2fa === true;
    } catch {
      // A body that is not JSON is a plain success.
    }
    return { cookies: response.headers.getSetCookie(), requires2fa };
  }

  async function callback(event) {
    const query = event.queryStringParameters ?? {};
    if (query.error) {
      throw new Failure("oauth_error");
    }
    if (!query.code || !query.state) {
      throw new Failure("bad_request");
    }
    const flow = readFlowCookie(event.cookies);
    if (!flow || !sameText(query.state, flow.state)) {
      throw new Failure("state_mismatch");
    }
    const token = await exchangeCode(query.code, flow.verifier);
    const handle = handleFrom(typeof token === "string" ? decodeClaims(token) : undefined, env, now() / 1000);
    const session = await signIn(handle, await readPassword(handle));
    return redirect(session.requires2fa ? "/#/login/webauthn" : "/", [...session.cookies, CLEARED_FLOW_COOKIE]);
  }

  return async (event) => {
    const method = event.requestContext?.http?.method;
    try {
      if (method === "GET" && event.rawPath === "/sso/start") {
        return start();
      }
      if (method === "GET" && event.rawPath === "/sso/callback") {
        return await callback(event);
      }
      return pages.notFound();
    } catch (error) {
      const failure = error instanceof Failure ? error : new Failure("internal", 500);
      log(JSON.stringify({ code: failure.code }));
      return pages.failure(failure.status);
    }
  };
}

const SSM_OPERATIONS = ["GetParameter"];
const COGNITO_OPERATIONS = ["DescribeUserPoolClient"];

function bind(sdk, client, operations) {
  return Object.fromEntries(
    operations.map((name) => [name, (input) => client.send(new sdk[`${name}Command`](input))]),
  );
}

async function buildHandler() {
  const [cognitoSdk, ssmSdk] = await Promise.all([
    import("@aws-sdk/client-cognito-identity-provider"),
    import("@aws-sdk/client-ssm"),
  ]);
  return createHandler({
    fetch: globalThis.fetch,
    ssm: bind(ssmSdk, new ssmSdk.SSMClient({}), SSM_OPERATIONS),
    cognito: bind(cognitoSdk, new cognitoSdk.CognitoIdentityProviderClient({}), COGNITO_OPERATIONS),
    now: Date.now,
    random: randomBytes,
    env: process.env,
    brand: JSON.parse(readFileSync(new URL("./brand.json", import.meta.url), "utf8")),
  });
}

let cachedHandler;

export const handler = async (event) => {
  cachedHandler ??= buildHandler().catch((error) => {
    cachedHandler = undefined;
    throw error;
  });
  return (await cachedHandler)(event);
};
