/* /api/account: signing in with Google and keeping the session. All the site keeps from
   Google is the account identifier, the first name and the e-mail address. The address is
   for the owner to know who uses the site and to write to them: only stats.cjs reads it,
   and no answer to anybody else carries it. */
"use strict";
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { ApiError, sendJson, clientIp, createLimiter } = require("./http.cjs");

const HOUR = 3600000,
  DAY = 24 * HOUR;
const SESSION = "__Host-session",
  LOGIN = "__Host-login",
  UNCOUNTED = "__Host-uncounted"; // a browser of the owner, left out of the statistics
const sha = (text) => createHash("sha256").update(text).digest("base64url");
const token = () => randomBytes(32).toString("base64url");
const same = (a, b) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function cookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const cut = part.indexOf("=");
    if (part.slice(0, cut).trim() === name) return part.slice(cut + 1).trim();
  }
  return "";
}
const cleanEmail = (value) =>
  typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value) ? value : null;
const setCookie = (name, value, seconds) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

// Where the person signed in from: the start page or that of a language.
const startPage = (pathname) => /^\/([a-z]{2})?$/.exec(pathname || "")?.[1] || "";

// What answers when the server has no Google keys: the site works without accounts.
function accountsOff() {
  const notFound = () => {
    throw new ApiError(404, "not_found");
  };
  return {
    read: (req, res) => sendJson(res, 200, { login: false }),
    authenticate() {
      throw new ApiError(401, "sign_in");
    },
    isOwner: () => false,
    ownerAsks: () => false,
    uncounted: () => false,
    signIn: notFound,
    callback: notFound,
    signOut: notFound,
    remove: notFound,
    purge() {},
  };
}

function createAccounts({
  db,
  origin,
  clientId,
  clientSecret,
  owner = "", // the account that sees the numbers of the site (stats.cjs)
  fetch: fetcher = fetch,
  authorizeUrl = "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl = "https://oauth2.googleapis.com/token",
  sessionDays = 180,
  loginsPerHour = 40,
  now = Date.now,
} = {}) {
  if (!db || !origin || !clientId || !clientSecret) return accountsOff();
  const redirectUri = new URL("/api/account/callback", origin).href;
  const sessionSeconds = (sessionDays * DAY) / 1000;
  const logins = createLimiter(loginsPerHour, HOUR),
    requests = createLimiter(600, 60000);
  const q = {
    byGoogle: db.prepare("SELECT id FROM accounts WHERE google = ?"),
    create: db.prepare(
      "INSERT INTO accounts (id, google, name, email, created_at) VALUES (?, ?, ?, ?, ?)",
    ),
    refresh: db.prepare(
      "UPDATE accounts SET name = ?, email = COALESCE(?, email) WHERE id = ?",
    ),
    remove: db.prepare("DELETE FROM accounts WHERE id = ?"),
    openSession: db.prepare(
      "INSERT INTO sessions (hash, account, expires_at) VALUES (?, ?, ?)",
    ),
    findSession: db.prepare(
      `SELECT a.id, a.name, s.hash, s.expires_at FROM sessions s
       JOIN accounts a ON a.id = s.account WHERE s.hash = ? AND s.expires_at > ?`,
    ),
    extendSession: db.prepare("UPDATE sessions SET expires_at = ? WHERE hash = ?"),
    closeSession: db.prepare("DELETE FROM sessions WHERE hash = ?"),
    dropExpired: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
    markDeleted: db.prepare(
      "INSERT OR REPLACE INTO deleted_accounts (id, deleted_at) VALUES (?, ?)",
    ),
    dropDeleted: db.prepare("DELETE FROM deleted_accounts WHERE deleted_at < ?"),
  };
  const purge = () => {
    q.dropExpired.run(now());
    q.dropDeleted.run(now() - 60 * DAY);
  };
  purge();

  const redirect = (res, to, cookies) => {
    res.writeHead(302, {
      Location: to,
      "Set-Cookie": cookies,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Length": 0,
    });
    res.end();
  };
  const accountOf = (req) => {
    const value = cookie(req, SESSION);
    return value ? q.findSession.get(sha(value), now()) : undefined;
  };

  function signIn(req, res, params) {
    if (!logins.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    // Only this browser knows the three: they tie Google's answer to it.
    const state = token(),
      nonce = token(),
      verifier = token();
    const to = new URL(authorizeUrl);
    to.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: sha(verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    const from = startPage(params.get("return"));
    redirect(res, to.href, [
      setCookie(LOGIN, [state, nonce, verifier, from].join("."), 600),
    ]);
  }

  // The id_token comes straight from Google over TLS, which already proves where it
  // came from (OpenID Connect Core, 3.1.3.7). Audience, expiry and nonce are left.
  async function identify(code, nonce, verifier) {
    const response = await fetcher(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`token exchange ${response.status}`);
    const { id_token: idToken } = await response.json();
    const claims = JSON.parse(
      Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"),
    );
    const trusted =
      ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) &&
      claims.aud === clientId &&
      claims.exp * 1000 > now() - 60000 &&
      typeof claims.nonce === "string" &&
      same(claims.nonce, nonce) &&
      /^[\w.-]{1,255}$/.test(claims.sub);
    if (!trusted) throw Error("identity refused");
    return {
      google: claims.sub,
      name: String(claims.given_name || claims.name || "").slice(0, 60),
      email: claims.email_verified === true ? cleanEmail(claims.email) : null,
    };
  }

  async function callback(req, res, params) {
    if (!logins.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const clearLogin = setCookie(LOGIN, "", 0);
    const [state, nonce, verifier, from] = cookie(req, LOGIN).split(".");
    const start = "/" + startPage("/" + (from || ""));
    if (params.get("error") === "access_denied")
      return redirect(res, start, [clearLogin]);
    try {
      if (!state || !verifier || !same(params.get("state") || "", state))
        throw Error("unknown request");
      const person = await identify(params.get("code") || "", nonce, verifier);
      let account = q.byGoogle.get(person.google)?.id;
      if (account) q.refresh.run(person.name, person.email, account);
      else {
        // The same id as before for somebody who deleted the account and came back.
        account = sha("account:" + person.google).slice(0, 22);
        q.create.run(account, person.google, person.name, person.email, now());
      }
      const previous = cookie(req, SESSION);
      if (previous) q.closeSession.run(sha(previous));
      const value = token();
      q.openSession.run(sha(value), account, now() + sessionDays * DAY);
      redirect(res, start + "#signed-in", [
        clearLogin,
        setCookie(SESSION, value, sessionSeconds),
      ]);
    } catch (error) {
      console.error(`sign-in refused (${error.code || error.message})`);
      redirect(res, start + "#sign-in-failed", [clearLogin]);
    }
  }

  const isOwner = (id) => !!owner && id === owner;
  const ownerAsks = (req) => isOwner(accountOf(req)?.id);
  const uncounted = (req) => cookie(req, UNCOUNTED) === "1" || ownerAsks(req);

  function read(req, res) {
    const account = accountOf(req);
    if (!account) return sendJson(res, 200, { login: true, account: null });
    const cookies = [];
    // Whoever keeps using the site never has to sign in again.
    if (account.expires_at - now() < (sessionDays - 7) * DAY) {
      q.extendSession.run(now() + sessionDays * DAY, account.hash);
      cookies.push(setCookie(SESSION, cookie(req, SESSION), sessionSeconds));
    }
    const { id, name } = account;
    const own = isOwner(id) ? { owner: true } : {};
    // Browsers keep a cookie for 400 days at most, and each visit starts them again.
    if (own.owner) cookies.push(setCookie(UNCOUNTED, "1", (400 * DAY) / 1000));
    const headers = cookies.length ? { "Set-Cookie": cookies } : {};
    sendJson(res, 200, { login: true, account: { id, name, ...own } }, headers);
  }

  function authenticate(req) {
    const account = accountOf(req);
    if (!account) throw new ApiError(401, "sign_in");
    if (!requests.take(account.id)) throw new ApiError(429, "rate_limited");
    return account.id;
  }

  const leave = (res) =>
    sendJson(res, 200, { ok: true }, { "Set-Cookie": setCookie(SESSION, "", 0) });

  function signOut(req, res) {
    const value = cookie(req, SESSION);
    if (value) q.closeSession.run(sha(value));
    leave(res);
  }

  function remove(req, res) {
    const account = authenticate(req);
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const table of ["decks", "account_links", "sessions"])
        db.prepare(`DELETE FROM ${table} WHERE account = ?`).run(account);
      q.remove.run(account);
      q.markDeleted.run(account, now());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    leave(res);
  }

  return { signIn, callback, read, authenticate, isOwner, ownerAsks, uncounted, signOut, remove, purge };
}

module.exports = { createAccounts };
