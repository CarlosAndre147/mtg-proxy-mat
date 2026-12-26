/* /api/account: entrar com o Google e manter a sessão. O site guarda do Google só o
   identificador da conta e o primeiro nome; não pede e-mail nem foto. */
"use strict";
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { ApiError, sendJson, clientIp, createLimiter } = require("./http.cjs");

const DAY = 86400000;
const SESSION = "__Host-sessao",
  LOGIN = "__Host-login";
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
const setCookie = (name, value, seconds) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

function createAccounts({
  db,
  origin: origem,
  clientId,
  clientSecret,
  fetch: fetcher = fetch,
  autorizar = "https://accounts.google.com/o/oauth2/v2/auth",
  trocar = "https://oauth2.googleapis.com/token",
  sessionDays = 180,
  loginsPorHora = 40,
  now = Date.now,
} = {}) {
  const ligado = !!(db && origem && clientId && clientSecret);
  if (!ligado)
    return {
      read: (req, res) => sendJson(res, 200, { login: false }),
      authenticate() {
        throw new ApiError(401, "sign_in");
      },
      ...Object.fromEntries(
        ["signIn", "callback", "signOut", "remove"].map((name) => [
          name,
          () => {
            throw new ApiError(404, "not_found");
          },
        ]),
      ),
      purge() {},
    };
  const volta_ = new URL("/api/account/callback", origem).href;
  const logins = createLimiter(loginsPorHora, 3600000),
    pedidos = createLimiter(600, 60000);
  const q = {
    porGoogle: db.prepare("SELECT id FROM contas WHERE google = ?"),
    criar: db.prepare(
      "INSERT INTO contas (id, google, nome, criada) VALUES (?, ?, ?, ?)",
    ),
    nomear: db.prepare("UPDATE contas SET nome = ? WHERE id = ?"),
    abrir: db.prepare(
      "INSERT INTO sessoes (hash, conta, expira) VALUES (?, ?, ?)",
    ),
    achar: db.prepare(
      `SELECT c.id, c.nome, s.hash, s.expira FROM sessoes s
       JOIN contas c ON c.id = s.conta WHERE s.hash = ? AND s.expira > ?`,
    ),
    esticar: db.prepare("UPDATE sessoes SET expira = ? WHERE hash = ?"),
    fechar: db.prepare("DELETE FROM sessoes WHERE hash = ?"),
    vencer: db.prepare("DELETE FROM sessoes WHERE expira <= ?"),
    excluir: db.prepare(
      "INSERT OR REPLACE INTO excluidas (id, quando) VALUES (?, ?)",
    ),
    esquecer: db.prepare("DELETE FROM excluidas WHERE quando < ?"),
  };
  const purge = () => {
    q.vencer.run(now());
    q.esquecer.run(now() - 60 * DAY);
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
  const buscar = (req) => {
    const value = cookie(req, SESSION);
    return value ? q.achar.get(sha(value), now()) : undefined;
  };

  // De volta à página de onde a pessoa saiu: a inicial ou a de um idioma.
  const pagina = (de) => /^\/([a-z]{2})?$/.exec(de || "")?.[1] || "";
  function entrar(req, res, params) {
    if (!logins.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    // Só este navegador conhece os três: prendem a volta do Google a ele.
    const state = token(),
      nonce = token(),
      verifier = token();
    const to = new URL(autorizar);
    to.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: volta_,
      response_type: "code",
      scope: "openid profile",
      state,
      nonce,
      code_challenge: sha(verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    redirect(res, to.href, [
      setCookie(
        LOGIN,
        [state, nonce, verifier, pagina(params.get("return"))].join("."),
        600,
      ),
    ]);
  }

  // O id_token chega direto do Google por TLS, então a origem dele já está
  // provada (OpenID Connect Core, 3.1.3.7); faltam o destino, o prazo e o nonce.
  async function identidade(code, nonce, verifier) {
    const response = await fetcher(trocar, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: volta_,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`troca ${response.status}`);
    const { id_token: idToken } = await response.json();
    const dados = JSON.parse(
      Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"),
    );
    if (
      !["https://accounts.google.com", "accounts.google.com"].includes(
        dados.iss,
      ) ||
      dados.aud !== clientId ||
      !(dados.exp * 1000 > now() - 60000) ||
      typeof dados.nonce !== "string" ||
      !same(dados.nonce, nonce) ||
      !/^[\w.-]{1,255}$/.test(dados.sub)
    )
      throw Error("identidade recusada");
    return {
      google: dados.sub,
      nome: String(dados.given_name || dados.name || "").slice(0, 60),
    };
  }

  async function volta(req, res, params) {
    if (!logins.take(clientIp(req))) throw new ApiError(429, "rate_limited");
    const limpar = setCookie(LOGIN, "", 0);
    const [state, nonce, verifier, de] = cookie(req, LOGIN).split(".");
    const inicio = "/" + pagina("/" + (de || ""));
    if (params.get("error") === "access_denied")
      return redirect(res, inicio, [limpar]);
    try {
      if (!state || !verifier || !same(params.get("state") || "", state))
        throw Error("pedido desconhecido");
      const quem = await identidade(params.get("code") || "", nonce, verifier);
      let conta = q.porGoogle.get(quem.google)?.id;
      if (conta) q.nomear.run(quem.nome, conta);
      else {
        // O mesmo de antes para quem excluiu a conta e voltou.
        conta = sha("conta:" + quem.google).slice(0, 22);
        q.criar.run(conta, quem.google, quem.nome, now());
      }
      const antiga = cookie(req, SESSION);
      if (antiga) q.fechar.run(sha(antiga));
      const value = token();
      q.abrir.run(sha(value), conta, now() + sessionDays * DAY);
      redirect(res, inicio + "#entrou", [
        limpar,
        setCookie(SESSION, value, (sessionDays * DAY) / 1000),
      ]);
    } catch (error) {
      console.error(`login recusado (${error.code || error.message})`);
      redirect(res, inicio + "#login-falhou", [limpar]);
    }
  }

  function ver(req, res) {
    const conta = buscar(req);
    if (!conta) return sendJson(res, 200, { login: true, conta: null });
    const headers = {};
    // Quem usa o site não precisa entrar de novo.
    if (conta.expira - now() < (sessionDays - 7) * DAY) {
      q.esticar.run(now() + sessionDays * DAY, conta.hash);
      headers["Set-Cookie"] = setCookie(
        SESSION,
        cookie(req, SESSION),
        (sessionDays * DAY) / 1000,
      );
    }
    sendJson(
      res,
      200,
      { login: true, conta: { id: conta.id, nome: conta.nome } },
      headers,
    );
  }

  function exigir(req) {
    const conta = buscar(req);
    if (!conta) throw new ApiError(401, "sign_in");
    if (!pedidos.take(conta.id)) throw new ApiError(429, "rate_limited");
    return conta.id;
  }

  function sair(req, res) {
    const value = cookie(req, SESSION);
    if (value) q.fechar.run(sha(value));
    sendJson(res, 200, { ok: true }, { "Set-Cookie": setCookie(SESSION, "", 0) });
  }

  function apagar(req, res) {
    const conta = exigir(req);
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const table of ["decks", "links_conta", "sessoes"])
        db.prepare(`DELETE FROM ${table} WHERE conta = ?`).run(conta);
      db.prepare("DELETE FROM contas WHERE id = ?").run(conta);
      q.excluir.run(conta, now());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    sendJson(res, 200, { ok: true }, { "Set-Cookie": setCookie(SESSION, "", 0) });
  }

  return {
    signIn: entrar,
    callback: volta,
    read: ver,
    authenticate: exigir,
    signOut: sair,
    remove: apagar,
    purge,
  };
}

module.exports = { createAccounts };
