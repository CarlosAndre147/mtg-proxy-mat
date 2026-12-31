// The numbers page, which the server only gives to the owner. It fetches one period at a
// time from /api/account/stats and draws it. Whatever came from outside (domains, campaigns)
// only enters the page as text.
(() => {
  "use strict";
  const root = document.getElementById("stats");
  if (!root) return;
  const DAY = 86400000,
    NONE = "—";

  /* ---- Words ---- */

  const LABELS = {
    page: {
      "/": "Início", "#table": "Mesa", "/precons": "Lista de precons", "/guide": "Guia", "/about": "Sobre",
      "/a4-or-a3": "A4 ou A3", "/custom-cards": "Cartas personalizadas", "/play": "Jogar", "/play/horde-mode": "Horda de zumbis", "/play/solo-playtest": "Testar um deck", "/privacy": "Privacidade", "/decks": "Decks da comunidade",
      "/precons/standard-pioneer": "Precons de Standard e Pioneer", "/precons/duel-decks": "Duel Decks", "/precons/starter-decks": "Precons para começar",
      "/precons/jumpstart": "Jumpstart", "/precons/set-decks": "Decks de coleções", "/precons/multiplayer": "Precons de multiplayer",
      "/precons/world-championship": "Decks do mundial", "/precons/special-decks": "Precons especiais",
    },
    source: {
      archidekt: "Archidekt", mtgtop8: "MTGTop8", cubecobra: "CubeCobra", moxfield: "Moxfield", other: "Outro site",
      list: "Lista colada", precon: "Precon", link: "Link do Proxy Mat", file: "Arquivo", single: "Carta avulsa",
    },
    reason: {
      not_found: "não encontrado", unavailable: "site fora do ar", rate_limited: "limite de pedidos", offline: "sem internet",
      empty: "veio vazio", url: "endereço errado", unreadable: "não deu para ler", moxfield: "bloqueio do Moxfield", other: "outro motivo",
    },
    browser: { chrome: "Chrome", edge: "Edge", firefox: "Firefox", safari: "Safari", opera: "Opera", samsung: "Samsung Internet" },
    os: { windows: "Windows", android: "Android", ios: "iPhone e iPad", mac: "Mac", linux: "Linux", chromeos: "ChromeOS" },
    device: { computer: "Computador", phone: "Celular", tablet: "Tablet" },
    referrer: { direct: "Direto, sem site de origem", others: "Outros sites" },
    type: {
      creature: "Criatura", planeswalker: "Planeswalker", battle: "Batalha", artifact: "Artefato",
      enchantment: "Encantamento", instant: "Mágica instantânea", sorcery: "Feitiço", land: "Terreno",
    },
    color: { W: "Branco", U: "Azul", B: "Preto", R: "Vermelho", G: "Verde", C: "Incolor" },
    how: { cancel: "Cancelou", failed: "Falhou", left: "Saiu da página" },
    at: {
      prepare: "preparando", sheets: "montando as folhas", save: "salvando", network: "baixando imagens",
      pending: "com cartas pendentes", window: "na janela de impressão", other: "em outro momento",
    },
    step: {
      arrived: "Chegada", home: "Início", precons: "Lista de precons", precon: "Página de precon", guide: "Guia", about: "Sobre",
      "a4-or-a3": "A4 ou A3", "custom-cards": "Cartas personalizadas", decks: "Decks da comunidade", play: "Jogar", "play/horde-mode": "Horda de zumbis", "play/solo-playtest": "Testar um deck", privacy: "Privacidade", table: "Mesa", import: "Importou", import_failed: "Importação falhou",
      pdf: "Fez o PDF", pdf_end: "Parou o PDF", game: "Começou uma partida", game_end: "Terminou a partida",
    },
    tool: {
      library: "Abrir a biblioteca", share: "Compartilhar", link_copied: "Copiar o link", link_sent: "Enviar o link",
      copy_downloaded: "Baixar uma cópia", file_downloaded: "Baixar o arquivo do deck", changed_only: "PDF só com o que mudou",
      test_sheet: "Folha de teste", download_again: "Baixar o PDF de novo", history: "Abrir o histórico",
      history_update: "Atualizar pelo histórico", history_restore: "Restaurar uma versão", history_undo: "Desfazer no histórico",
      sheets: "Ver as folhas", card_opened: "Abrir uma carta", edition_swap: "Trocar a edição",
      sharpness_undone: "Desfazer a imagem melhor", translation: "Traduzir cartas", text_edited: "Editar o texto",
      single_card: "Imprimir carta avulsa", card_added: "Adicionar carta", card_removed: "Tirar carta",
      set_change: "Trocar a coleção", undo: "Desfazer", theme: "Trocar o tema", language: "Trocar o idioma", help: "Ajuda",
      price: "Preço da impressão", sign_in: "Entrar na conta", sign_out: "Sair da conta", account_delete: "Excluir a conta",
      precon_filter: "Filtrar precons", deck_search: "Procurar decks da comunidade", deck_opened: "Ver um deck da comunidade", a4_or_a3: "Calculadora A4 ou A3", panel_closed: "Fechar o painel do PDF",
      changed_ignored: "Ignorar o aviso de mudança",
      play: "Jogar", art: "Abrir o editor de arte", art_saved: "Salvar arte ou texto da carta", commander_set: "Escolher o comandante",
      card_search: "Procurar carta na mesa", pick: "Selecionar cartas", pick_out: "Tirar as selecionadas do PDF", pick_only: "PDF só com as selecionadas",
      translate_again: "Tentar a tradução de novo", versions: "Escolher entre versões da conta", precon_check: "Comparar com o precon",
    },
    way: { alone: "Sozinho", horde: "Horda de zumbis", race: "Corrida" },
    level: { easy: "Fácil", normal: "Normal", hard: "Difícil", original: "Original", other: "Ajustada durante a partida" },
    ghost: { none: "Sem fantasma", easy: "Fantasma fácil", normal: "Fantasma normal", hard: "Fantasma difícil" },
    format: { commander: "Commander", brawl: "Brawl", oathbreaker: "Oathbreaker", pauper: "Pauper Commander", constructed: "Construído", limited: "Limitado" },
    end: { won: "Vitórias", lost: "Derrotas", gave_up: "Desistências" },
    work: {
      alone: "A mesa fez sozinha", chosen: "A mesa fez depois de uma escolha", yes: "Era opcional e a pessoa quis",
      cast: "Mágica ou habilidade que a pessoa usou", no: "A pessoa pulou", hand: "Ficou para a pessoa fazer",
    },
    gameTool: {
      roll: "Rolar dado ou moeda", token: "Criar ficha", copy: "Copiar carta", counters: "Pôr ou tirar marcador", proliferate: "Proliferar",
      double: "Dobrar marcadores", size: "Mudar força e resistência", words: "Dar uma habilidade", flip: "Virar a carta", face_down: "Virar para baixo",
      attach: "Anexar", mana: "Anotar mana", life: "Mudar a vida", commander_damage: "Dano de comandante", commander_tax: "Taxa do comandante",
      player_counters: "Marcadores do jogador", library_order: "Arrumar o topo do grimório", mill: "Triturar ou exilar do topo", sideboard: "Trocar com o sideboard",
      mulligan: "Mulligan", give_up: "Desistir da corrida", undo: "Desfazer", redo: "Refazer", log: "Voltar pelo histórico",
    },
    by: { deck: "Partes do deck", type: "Tipo", cost: "Valor de mana", color: "Cor", rarity: "Raridade" },
    sort: { deck: "Como na lista", name: "Nome", cost: "Valor de mana", type: "Tipo", color: "Cor", rarity: "Raridade", quantity: "Cópias" },
  };
  const number = new Intl.NumberFormat("pt-BR"),
    short = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }),
    one = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }),
    percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 }),
    names = (type) => {
      const list = new Intl.DisplayNames("pt-BR", { type, fallback: "none" });
      return (code) => {
        try {
          return list.of(code);
        } catch {}
      };
    },
    joined = new Intl.ListFormat("pt-BR"),
    regions = names("region"),
    languages = names("language");
  const upper = (s) => s && s[0].toUpperCase() + s.slice(1);
  // Not in names such as PDF.
  const lower = (s) => (/^.\p{Lu}/u.test(s) ? s : s[0].toLowerCase() + s.slice(1));
  const label = (kind) => (key) => LABELS[kind][key] || (key === "other" ? "Outro" : key);
  const country = (key) => (key === "XX" ? "Desconhecido" : key === "T1" ? "Rede Tor" : regions(key) || key);
  const language = (key) => (key === "other" ? "Outro" : upper(languages(key)) || key);
  const bytes = (n) =>
    n >= 1 << 30 ? `${one.format(n / (1 << 30))} GB` : n >= 1 << 20 ? `${one.format(n / (1 << 20))} MB` : `${number.format(Math.ceil(n / 1024))} KB`;
  const duration = (s) =>
    s < 60 ? `${one.format(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${one.format(s / 3600)} h`;
  const date = (day, options = { day: "numeric", month: "short" }) =>
    new Date(day + "T12:00:00Z").toLocaleDateString("pt-BR", { timeZone: "UTC", ...options }).replace(/\.(?=$| )/g, "");
  const fullDate = (day) => date(day, { day: "numeric", month: "long", year: "numeric" });
  const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (day, n) => isoOf(Date.parse(day) + n * DAY);
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY) + 1;

  /* ---- Pieces ---- */

  function h(tag, props, ...children) {
    const [name, ...classes] = tag.split("."),
      node = document.createElement(name);
    if (classes.length) node.className = classes.join(" ");
    for (const [key, value] of Object.entries(props || {}))
      if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (key.startsWith("--")) node.style.setProperty(key, value);
      else if (value === true) node.setAttribute(key, "");
      else if (value !== false && value != null) node.setAttribute(key, value);
    node.append(...children.flat().filter((c) => c != null && c !== false));
    return node;
  }
  function svg(tag, props, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
    node.append(...children);
    return node;
  }

  let empty = []; // titles of the section being drawn that have nothing to show
  const block = (title, body, { note, wide } = {}) =>
    h(wide ? "section.st-block.wide" : "section.st-block", null, h("h3", null, title), body, note && h("p.st-note", null, note));

  // From most to least: name, bar, how many and which part of the whole.
  function list(title, rows, { name = (k) => k, href, open, share = true, total, limit = 8, format = number.format, ...rest } = {}) {
    rows = (rows || []).filter((r) => r.n > 0);
    if (!rows.length) return void empty.push(title);
    const max = Math.max(...rows.map((r) => r.n)),
      sum = total ?? rows.reduce((a, r) => a + r.n, 0);
    const line = (r) => {
      const text = r.label ?? name(r.key),
        link = href?.(r);
      const item = h(
        "li",
        { "--w": `${(r.n / max) * 100}%` },
        link
          ? h("a.st-name", { href: link }, text)
          : open
            ? h("button.st-name", { type: "button", "aria-expanded": "false", onclick: (e) => open(r, item, e.currentTarget) }, text)
            : h("span.st-name", null, text),
        h("b", null, format(r.n)),
        share && h("i", null, r.n / sum < 0.01 ? "<1%" : percent.format(r.n / sum)),
      );
      return item;
    };
    const items = h(share ? "ol.st-list.shared" : "ol.st-list", null, rows.slice(0, limit).map(line));
    const more =
      rows.length > limit &&
      h("button.quiet.st-more", {
        type: "button",
        onclick: (e) => {
          items.append(...rows.slice(limit).map(line));
          const next = items.children[limit].firstElementChild;
          if (next.matches("span")) next.tabIndex = -1;
          next.focus();
          e.currentTarget.remove();
        },
      }, `Mostrar todos os ${number.format(rows.length)}`);
    return block(title, [items, more || null], rest);
  }

  // Values that have an order: size of the deck, hour of the day.
  function columns(title, bars, { every = 1, ...rest } = {}) {
    const max = Math.max(...bars.map((b) => b.n));
    if (!(max > 0)) return void empty.push(title);
    const sum = bars.reduce((a, b) => a + b.n, 0);
    return block(
      title,
      h("ol.st-columns", null, bars.map((b, i) =>
        h("li", { "--h": b.n / max, "data-tip": `${b.long || b.label}: ${number.format(b.n)} (${percent.format(b.n / sum)})`, tabindex: "0" },
          h("span.st-hidden", null, `${b.long || b.label}: ${number.format(b.n)}`),
          h("em", { "aria-hidden": "true" }, i % every ? "" : b.label),
        ))),
      rest,
    );
  }
  // The server keeps the upper bound of each range, and "+" for what is above them all.
  function ranges(rows, limits, unit = "") {
    const by = Object.fromEntries((rows || []).map((r) => [r.key, r.n]));
    return [...limits, "+"].map((limit, i) => {
      const last = limits.at(-1);
      return {
        n: by[limit] || 0,
        label: limit === "+" ? `+${number.format(last)}` : number.format(limit),
        long: limit === "+" ? `mais de ${number.format(last)}${unit}` : `até ${number.format(limit)}${limit === 1 ? unit.replace(/s$/, "") : unit}`,
      };
    });
  }
  const facts = (title, rows, options) =>
    block(title, h("dl.st-facts", null, rows.filter(Boolean).map(([k, v]) => h("div", null, h("dt", null, k), h("dd", null, v)))), options);

  // Blocks of any height without holes between them: each takes as many of the grid's
  // 1px rows as it is tall, and the next one fits where there is room.
  const heights = new ResizeObserver((entries) => {
    for (const { target } of entries) target.style.gridRowEnd = `span ${Math.ceil(target.offsetHeight) + 32}`;
  });
  function pack(blocks) {
    for (const b of blocks) heights.observe(b);
    return h("div.st-grid", null, blocks);
  }

  function section(id, title, blocks, note) {
    const missing = empty;
    empty = [];
    blocks = blocks.filter(Boolean);
    return h("section.st-section", { id },
      h("h2", null, title),
      note && h("p.st-lead", null, note),
      blocks.length ? pack(blocks) : null,
      missing.length
        ? h("p.st-note", null, blocks.length ? `Ainda sem registro no período: ${missing.map(lower).join(", ")}.` : "Nada aconteceu aqui neste período.")
        : null,
    );
  }

  /* ---- The chart ---- */

  const METRICS = [
    ["arrivals", "Chegadas"], ["views", "Páginas vistas"], ["imports", "Decks importados"], ["pdfs", "PDFs feitos"],
    ["sheets", "Folhas"], ["cards", "Cartas nos PDFs"], ["games", "Partidas"], ["turns", "Turnos jogados"],
    ["minutes", "Minutos jogados"], ["tools", "Usos de ferramentas"], ["failures", "Importações que falharam"], ["errors", "Erros no navegador"],
  ];
  let metric = "arrivals";
  const totalOf = (days, key) => Object.values(days || {}).reduce((n, d) => n + (d[key] || 0), 0);

  // A bar per day, and per week or month once the days no longer fit.
  function buckets(data, key) {
    const { from, days } = data.range,
      by = days > 730 ? "month" : days > 92 ? "week" : "day",
      out = [];
    for (let i = 0; i < days; i++) {
      const day = addDays(from, i),
        fresh = by === "day" || !out.length || (by === "week" ? i % 7 === 0 : day.endsWith("-01"));
      if (fresh) out.push({ from: day, to: day, n: 0, before: data.previous ? 0 : null });
      const b = out.at(-1);
      b.to = day;
      b.n += data.days[day]?.[key] || 0;
      if (data.previous) b.before += data.daysBefore[addDays(data.previous.from, i)]?.[key] || 0;
    }
    return out;
  }
  // Round steps, five at most.
  function stepFor(max) {
    const power = 10 ** Math.max(0, Math.floor(Math.log10(max / 5)));
    return [1, 2, 2.5, 5, 10].map((m) => m * power).find((u) => Number.isInteger(u) && u * 5 >= max);
  }
  function chart(data) {
    const [key, title] = METRICS.find(([k]) => k === metric),
      all = buckets(data, key),
      H = 240, L = 44, B = 26, T = 10;
    const max = Math.max(1, ...all.map((b) => Math.max(b.n, b.before || 0))),
      step = stepFor(max),
      lines = Math.ceil(max / step),
      top = step * lines,
      tip = h("div.st-tip", { hidden: true }),
      frame = h("div.st-chart", null, tip);
    const span = (b) => (b.from === b.to ? date(b.from, { weekday: "short", day: "numeric", month: "short" }) : `${date(b.from)} a ${date(b.to)}`);
    function draw() {
      const W = Math.floor(frame.clientWidth);
      if (!W) return;
      const slot = (W - L) / all.length,
        bar = Math.max(1, Math.min(28, slot - 2)),
        y = (n) => T + (H - T - B) * (1 - n / top),
        x = (i) => L + slot * (i + 0.5);
      const picture = svg("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
      for (let i = 0; i <= lines; i++) {
        const at = Math.round(y(step * i)) + 0.5;
        picture.append(
          svg("line", { x1: L, x2: W, y1: at, y2: at, class: i ? "grid" : "base" }),
          svg("text", { x: L - 8, y: at + 4, "text-anchor": "end" }, short.format(step * i)),
        );
      }
      const every = Math.ceil(64 / slot);
      all.forEach((b, i) => {
        if (b.n) {
          const r = Math.min(3, bar / 2, H - B - y(b.n)),
            left = x(i) - bar / 2;
          picture.append(svg("path", { class: "bar", d: `M${left} ${H - B}V${y(b.n) + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${H - B}z` }));
        }
        // The last label only when it does not touch the edge.
        if (i % every === 0 && x(i) + 24 < W) picture.append(svg("text", { x: x(i), y: H - 7, "text-anchor": "middle" }, date(b.from)));
      });
      if (data.previous && all.some((b) => b.before))
        for (const kind of ["before under", "before"]) picture.append(svg("path", { class: kind, d: all.map((b, i) => `${i ? "L" : "M"}${x(i)} ${y(b.before)}`).join("") }));
      const mark = svg("line", { class: "mark", y1: T, y2: H - B, x1: 0, x2: 0, visibility: "hidden" });
      picture.append(mark);
      frame.querySelector("svg")?.remove();
      frame.prepend(picture);
      const point = (clientX) => {
        const i = Math.floor((clientX - frame.getBoundingClientRect().left - L) / slot),
          b = all[Math.max(0, Math.min(all.length - 1, i))],
          at = x(all.indexOf(b));
        mark.setAttribute("x1", at);
        mark.setAttribute("x2", at);
        mark.setAttribute("visibility", "visible");
        tip.replaceChildren(h("span", null, span(b)), h("b", null, number.format(b.n)), b.before != null && h("span", null, `${number.format(b.before)} no período anterior`) || "");
        tip.hidden = false;
        tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, at - tip.offsetWidth / 2))}px`;
      };
      const leave = () => {
        tip.hidden = true;
        mark.setAttribute("visibility", "hidden");
      };
      picture.addEventListener("pointermove", (e) => point(e.clientX));
      picture.addEventListener("pointerdown", (e) => point(e.clientX));
      picture.addEventListener("pointerleave", leave);
    }
    new ResizeObserver(draw).observe(frame);
    const compared = data.previous && all.some((b) => b.before);
    const table = h("details.st-days", null, h("summary", null, "Ver em tabela"));
    table.addEventListener("toggle", () => {
      if (table.open && !table.querySelector("table"))
        table.append(h("div.table", null, h("table", null,
          h("thead", null, h("tr", null, h("th", { scope: "col" }, "Data"), METRICS.map(([, t]) => h("th", { scope: "col" }, t)))),
          h("tbody", null, buckets(data, "arrivals").map((b, i) => h("tr", null, h("th", { scope: "row" }, span(b)), METRICS.map(([k]) => h("td", null, number.format(columnsOf(data, k)[i].n))))).reverse()),
        )));
    });
    return [
      h("div.st-legend", null, h("span.now", null, title), compared && h("span.before", null, `${date(data.previous.from)} a ${date(data.previous.to)}`)),
      frame,
      table,
    ];
  }
  const cache = new WeakMap();
  function columnsOf(data, key) {
    if (!cache.has(data)) cache.set(data, {});
    return (cache.get(data)[key] ||= buckets(data, key));
  }

  /* ---- The sections ---- */

  const average = (c) => (c?.n ? c.total / c.n : null);
  const preconLink = (slug) => slug && `/pt/precons/${slug}`;

  function summary(data) {
    const place = h("div.st-plot");
    const redraw = () => place.replaceChildren(...(data.first && data.range.days > 1 ? chart(data) : []));
    const tiles = METRICS.map(([key, title]) => {
      const n = totalOf(data.days, key),
        was = data.previous ? totalOf(data.daysBefore, key) : null;
      const change = was ? (n - was) / was : null;
      return h("button.st-tile", {
        type: "button",
        "aria-pressed": String(key === metric),
        onclick: (e) => {
          metric = key;
          for (const t of e.currentTarget.parentNode.children) t.setAttribute("aria-pressed", String(t === e.currentTarget));
          redraw();
        },
      },
      h("span", null, title),
      h("b", null, number.format(n)),
      h("small", null, was == null ? "" : change == null ? (n ? "nenhum antes" : "") : change === 0 ? "igual a antes" : `${change > 0 ? "+" : "−"}${change > 9.99 ? `${number.format(Math.round(change + 1))} vezes` : percent.format(Math.abs(change))}, eram ${number.format(was)}`));
    });
    redraw();
    return summaryOf(tiles, place);
  }
  const summaryOf = (tiles, plot) =>
    h("section.st-section.st-summary", { id: "resumo" }, h("h2.st-hidden", null, "Resumo"), h("div.st-tiles", null, tiles), plot);

  function arriving({ counts: c }) {
    return section("chegadas", "De onde vêm", [
      list("Site de origem", c["arrival.source"]?.rows, { name: label("referrer"), total: c["arrival.source"]?.n }),
      list("País", c["arrival.country"]?.rows, { name: country, total: c["arrival.country"]?.n }),
      list("Página de entrada", c["arrival.page"]?.rows, { name: pageName, href: pageLink, total: c["arrival.page"]?.n }),
      list("Idioma do navegador", c["arrival.language"]?.rows, { name: language, total: c["arrival.language"]?.n }),
      list("Aparelho", c["arrival.device"]?.rows, { name: label("device") }),
      list("Navegador", c["arrival.browser"]?.rows, { name: label("browser") }),
      list("Sistema", c["arrival.os"]?.rows, { name: label("os") }),
      list("Origem da campanha", c["campaign.source"]?.rows),
      list("Meio da campanha", c["campaign.medium"]?.rows),
      list("Nome da campanha", c["campaign.name"]?.rows),
    ]);
  }

  let preconNames = {};
  const pageName = (p) => {
    if (LABELS.page[p]) return LABELS.page[p];
    const [, theme, slug] = /^\/precons\/(theme\/)?(.+)$/.exec(p) || [];
    return slug ? (theme ? `Tema ${slug.replaceAll("-", " ")}` : preconNames[slug] || slug) : label("page")(p);
  };
  const pageLink = (r) => (r.key[0] === "/" ? "/pt" + (r.key === "/" ? "" : r.key) : r.key === "#table" ? "/pt#table" : null);
  function pages({ counts: c, precons }) {
    const views = c["page.view"],
      isPrecon = (r) => /^\/precons\/(?!theme\/)/.test(r.key) && !LABELS.page[r.key];
    return section("paginas", "Páginas", [
      list("Mais vistas", views?.rows.filter((r) => !isPrecon(r)), { name: pageName, href: pageLink, total: views?.n }),
      list("Precons mais vistos", precons.viewed.filter(isPrecon), { name: pageName, href: pageLink, share: false }),
      list("Idioma das páginas", c["page.language"]?.rows, { name: language }),
      list("Buscas sem resultado", c["search.empty"]?.rows, { name: (k) => ({ home: "No início", precons: "Na lista de precons", decks: "Nos decks da comunidade" })[k] || k, share: false }),
    ]);
  }

  function importing({ counts: c, imports, precons }) {
    const rows = Object.entries(imports)
      .map(([key, r]) => ({ key, ...r, all: r.ok + r.failed }))
      .sort((a, b) => b.all - a.all);
    const reasons = (r) =>
      Object.entries(r.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${LABELS.reason[k] || k} (${number.format(n)})`).join(", ");
    if (!rows.length) empty.push("Por origem");
    return section("importacao", "Importação", [
      rows.length &&
        block("Por origem", h("div.table", null, h("table", null,
          h("thead", null, h("tr", null, ["Origem", "Deram certo", "Falharam", "Falha", "Motivos"].map((t) => h("th", { scope: "col" }, t)))),
          h("tbody", null, rows.map((r) => h("tr", null,
            h("th", { scope: "row" }, label("source")(r.key)), h("td", null, number.format(r.ok)), h("td", null, number.format(r.failed)),
            h(r.failed / r.all > 0.2 ? "td.bad" : "td", null, r.failed ? percent.format(r.failed / r.all) : NONE), h("td.text", null, reasons(r) || NONE)))),
        )), { wide: true }),
      list("Precons importados", precons.imported.map(preconRow), { href: (r) => preconLink(r.slug), total: c["import.precon"]?.n }),
      columns("Cartas por deck importado", ranges(c["import.size"]?.rows, CARD_COUNTS, " cartas"), { note: mean(c["import.size"], (v) => `Em média, ${number.format(Math.round(v))} cartas.`) }),
    ]);
  }
  const CARD_COUNTS = [20, 40, 60, 75, 100, 200, 400];
  const mean = (c, text) => (c?.n ? text(average(c)) : null);
  const preconRow = (p) => ({ key: p.precon, n: p.n, label: p.name || p.precon.replaceAll("_", " "), slug: p.slug });

  // The hours are kept in UTC and shown on the clock of whoever reads.
  function hoursOf(count, now) {
    const shift = Math.round(-new Date(now).getTimezoneOffset() / 60),
      by = Object.fromEntries((count?.rows || []).map((r) => [Number(r.key), r.n]));
    return Array.from({ length: 24 }, (_, i) => ({ label: `${i}h`, long: `das ${i}h às ${(i + 1) % 24}h`, n: by[(i - shift + 48) % 24] || 0 }));
  }

  function pdfs({ counts: c, now }) {
    const pick = (title, name, words) => list(title, c[name]?.rows, { name: (k) => words[k] || k });
    const made = c["pdf.sheets"]?.n || 0,
      arrivals = c["arrival.page"]?.n || 0,
      stopped = c["pdf.stopped"]?.n || 0;
    if (!made && !stopped) empty.push("PDFs");
    return section("pdfs", "PDFs", [
      (made || stopped) &&
        facts("Em média", [
          ["Folhas por PDF", made ? one.format(average(c["pdf.sheets"])) : NONE],
          ["Cartas por PDF", made ? number.format(Math.round(average(c["pdf.cards"]))) : NONE],
          ["Decks por PDF", made ? one.format(average(c["pdf.decks"])) : NONE],
          ["Espera até ficar pronto", c["pdf.took"]?.n ? duration(average(c["pdf.took"]) / 1000) : NONE],
          ["Da abertura da página ao PDF", made ? duration(average(c["pdf.since"])) : NONE],
          ["PDFs a cada 100 chegadas", arrivals ? one.format((made / arrivals) * 100) : NONE],
          ["Imagens trocadas por uma mais nítida, por PDF", made ? one.format(average(c["pdf.sharper"])) : NONE],
        ]),
      pick("Tipo", "pdf.total", { downloaded: "PDF completo", changed: "Só o que mudou", preview: "Prévia" }),
      pick("Papel", "pdf.paper", { a4: "A4", a3: "A3" }),
      pick("Tamanho da carta", "pdf.size", { card: "Tamanho real", sleeve: "Menor, para o sleeve" }),
      pick("Linhas de corte", "pdf.lines", { yes: "Com linhas", no: "Sem linhas" }),
      pick("Fichas", "pdf.tokens", { yes: "Com fichas", no: "Sem fichas" }),
      pick("Terrenos", "pdf.lands", { all: "Todos", "no-basic": "Sem os básicos", none: "Nenhum" }),
      pick("Cartas de dupla face", "pdf.dfc", { both: "Os dois lados", front: "Só a frente", none: "Nenhum lado" }),
      columns("Folhas por PDF", ranges(c["pdf.sheets"]?.rows, [1, 3, 6, 12, 25, 50, 100], " folhas")),
      columns("Cartas por PDF", ranges(c["pdf.cards"]?.rows, CARD_COUNTS, " cartas")),
      columns("Decks por PDF", ranges(c["pdf.decks"]?.rows, [1, 2, 3, 4, 6, 10], " decks")),
      columns("Espera, em segundos", ranges(c["pdf.took"]?.rows, [2, 5, 10, 20, 40, 80, 160], " segundos")),
      columns("Da abertura ao PDF, em minutos", ranges(c["pdf.since"]?.rows, [1, 2, 5, 10, 20, 40, 80], " minutos")),
      columns("Hora do dia", hoursOf(c["pdf.hour"], now), { every: 3 }),
      list("Onde o PDF parou", c["pdf.stopped"]?.rows, {
        name: (k) => {
          const [how, at] = k.split(":");
          return `${LABELS.how[how] || how} ${LABELS.at[at] || at}`;
        },
      }),
      list("País de quem imprime", c["pdf.country"]?.rows, { name: country, total: c["pdf.country"]?.n }),
      list("Aparelho de quem imprime", c["pdf.device"]?.rows, { name: label("device") }),
    ]);
  }

  // The editions of a card open under its name.
  async function showPrints(row, item, button) {
    const open = item.querySelector(".st-prints");
    button.setAttribute("aria-expanded", String(!open));
    if (open) return open.remove();
    const box = h("p.st-prints", null, waiting("st-line"));
    item.append(box);
    try {
      const { prints } = await get(`/stats/card?${new URLSearchParams({ name: row.key, ...chosen() })}`);
      box.textContent = prints.length
        ? prints.map((p) => `${(p.set_code || "sem edição").toUpperCase()} ${number.format(p.copies)}`).join(", ")
        : "Nenhuma edição saiu em três decks ou mais.";
    } catch {
      box.textContent = "Não carregou. Feche e abra de novo.";
    }
  }
  function printing({ counts: c, precons, cards, commanders, sets, colors, types, range }) {
    const month = (day) => date(day, { month: "long", year: "numeric" }),
      months = [...new Set([month(range.from), month(range.to)])].join(" a "),
      kept = `Contado por mês (${months}), a partir de três decks.`;
    const decks = c["print.colors"]?.n || 0;
    const combination = (k) => (k === "C" ? "Incolor" : upper(joined.format([...k].map((x) => lower(LABELS.color[x])))));
    return section("impressos", "O que imprimem", [
      list("Precons", precons.printed.map(preconRow), { href: (r) => preconLink(r.slug), total: c["print.precon"]?.n }),
      list("Comandantes", commanders.map((r) => ({ key: r.card, n: r.decks })), { open: showPrints, share: false, note: kept }),
      list("Cartas, em decks", cards.map((r) => ({ key: r.card, n: r.decks })), { open: showPrints, share: false, limit: 12, note: kept }),
      list("Edições, em cópias", sets.map((r) => ({ key: r.set_code.toUpperCase(), n: r.copies })), { share: false, note: kept }),
      list("Temas dos precons", precons.themes.map((t) => ({ key: t.theme, n: t.n })), { name: upper, share: false }),
      list("Cores", Object.entries(colors).map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n), { name: label("color"), total: decks, note: "Um deck de duas cores conta nas duas." }),
      list("Combinações de cores", c["print.colors"]?.rows, { name: combination }),
      list("Tipos de carta", types.map((t) => ({ key: t.type, n: t.cards })).sort((a, b) => b.n - a.n), { name: label("type") }),
      columns("Custo médio do deck", ranges(c["print.cost"]?.rows, [1, 1.5, 2, 2.5, 3, 3.5, 4, 5]), { note: mean(c["print.cost"], (v) => `Em média, ${one.format(v)} de mana.`) }),
      columns("Cartas por deck", ranges(c["print.size"]?.rows, CARD_COUNTS, " cartas"), { note: mean(c["print.size"], (v) => `Em média, ${number.format(Math.round(v))} cartas.`) }),
      list("De onde veio o deck", c["print.source"]?.rows, { name: label("source") }),
      list("Commander", c["print.commander"]?.rows, { name: (k) => (k === "yes" ? "Com comandante" : "Sem comandante") }),
    ]);
  }

  // The rows that a count with two parts ("horde:won") has for the first of them.
  const partOf = (count, part) =>
    Object.fromEntries((count?.rows || []).filter((r) => r.key.startsWith(part + ":")).map((r) => [r.key.slice(part.length + 1), r]));
  const REACHED = [1, 2, 3, 5, 7, 10, 15, 20, 30];
  const table = (title, heads, rows, options) =>
    rows.length
      ? block(title, h("div.table", null, h("table", null,
          h("thead", null, h("tr", null, heads.map((t) => h("th", { scope: "col" }, t)))),
          h("tbody", null, rows.map(([name, ...cells]) => h("tr", null, h("th", { scope: "row" }, name), cells.map((v) => h("td", null, v))))),
        )), { wide: true, ...options })
      : void empty.push(title);
  function games({ counts: c, precons, now }) {
    const all = c["game.way"]?.n || 0,
      by = Object.fromEntries((c["game.way"]?.rows || []).map((r) => [r.key, r.n])),
      arrivals = c["arrival.page"]?.n || 0,
      each = (n) => (all ? one.format((n || 0) / all) : NONE);
    if (!all) empty.push("Partidas");
    // One started before the period may reach its turns inside it.
    const ways = Object.keys(LABELS.way).filter((way) => by[way]),
      at = Object.fromEntries(ways.map((way) => [way, partOf(c["game.turn"], way)]));
    const reached = REACHED.filter((turn) => ways.some((way) => at[way][turn])).map((turn) => [
      `Turno ${turn}`,
      ...ways.map((way) => (at[way][turn] ? percent.format(Math.min(1, at[way][turn].n / by[way])) : NONE)),
    ]);
    const ended = (name, rows) => {
      const n = (how) => rows[how]?.n || 0,
        sum = Object.values(rows).reduce((a, r) => ({ n: a.n + r.n, total: a.total + r.total }), { n: 0, total: 0 });
      return sum.n && [name, `${number.format(n("won"))} (${percent.format(n("won") / sum.n)})`, number.format(n("lost")), name === LABELS.way.race ? number.format(n("gave_up")) : NONE, one.format(sum.total / sum.n)];
    };
    const ends = [
      ...Object.keys(LABELS.level).map((level) => ended(`Horda, ${lower(LABELS.level[level])}`, partOf(c["game.level_end"], level))),
      ended(LABELS.way.race, partOf(c["game.end"], "race")),
    ].filter(Boolean);
    return section("partidas", "Partidas", [
      all > 0 && facts("Como jogam", [
        ["Partidas começadas", number.format(all)],
        ["Partidas a cada 100 chegadas", arrivals ? one.format((all / arrivals) * 100) : NONE],
        ["Vezes que voltaram a uma partida salva", number.format(c["game.back"]?.n || 0)],
        ["Recomeços sem sair da mesa", number.format(c["game.start"]?.rows.find((r) => r.key === "again")?.n || 0)],
        ["Turnos por partida", each(c["game.turns"]?.n)],
        ["Tempo por partida", duration(((c["game.minutes"]?.total || 0) / all) * 60)],
        ["Vezes que desfizeram, por partida", each(c["game.undos"]?.n)],
      ]),
      list("Modo de jogo", c["game.way"]?.rows, { name: label("way") }),
      table("Partidas que chegam a cada turno", ["", ...ways.map((way) => (way === "horde" ? "Horda" : LABELS.way[way]))], reached, { wide: false }),
      table("Como as partidas terminam", ["Modo", "Vitórias", "Derrotas", "Desistiram", "Turno"], ends, { note: "O turno é a média das partidas que terminaram." }),
      list("Dificuldade da horda", c["game.level"]?.rows, { name: label("level") }),
      list("Oponentes na corrida", c["game.foes"]?.rows, { name: (k) => (k === "1" ? "Um oponente" : `${k} oponentes`) }),
      list("Oponente fantasma", c["game.ghost"]?.rows, { name: label("ghost") }),
      list("Formato", c["game.format"]?.rows, { name: label("format") }),
      list("Onde estava o deck", c["game.deck"]?.rows, { name: (k) => (k === "table" ? "Na mesa de impressão" : "Aberto só para jogar") }),
      list("De onde veio o deck jogado", c["game.source"]?.rows, { name: label("source") }),
      list("Precons mais jogados", precons.played.map(preconRow), { href: (r) => preconLink(r.slug), total: c["game.precon"]?.n }),
      columns("Hora em que jogam", hoursOf(c["game.hour"], now), { every: 3 }),
      list("Aparelho de quem joga", c["game.device"]?.rows, { name: label("device") }),
      list("País de quem joga", c["game.country"]?.rows, { name: country, total: c["game.country"]?.n }),
    ]);
  }
  function solving({ counts: c, plays, range }) {
    const kinds = Object.fromEntries((c["game.work"]?.rows || []).map((r) => [r.key, r.n])),
      n = (...keys) => keys.reduce((sum, k) => sum + (kinds[k] || 0), 0),
      done = n("alone", "chosen", "yes", "cast"),
      asked = done + n("no", "hand"),
      part = (a, b) => (b ? percent.format(a / b) : NONE);
    if (!asked) empty.push("Efeitos das cartas");
    const month = (day) => date(day, { month: "long", year: "numeric" }),
      months = [...new Set([month(range.from), month(range.to)])].join(" a "),
      cards = (title, what) => list(title, plays[what].map((r) => ({ key: r.card, n: r.games })), { share: false, limit: 12 });
    return section("mesa-resolve", "O que a mesa resolve", [
      asked > 0 && facts("Efeitos das cartas", [
        ["Efeitos que apareceram", number.format(asked)],
        ["Resolvidos pela mesa", part(done, asked)],
        ["Deixados para a pessoa", part(n("hand"), asked)],
        ["Desfeitos logo depois", part(n("undone"), done)],
      ]),
      list("O que houve com cada efeito", (c["game.work"]?.rows || []).filter((r) => r.key !== "undone"), { name: label("work") }),
      list("Ajuda da mesa ao começar", c["game.help"]?.rows, { name: (k) => ({ on: "Faz sozinha o obrigatório", ask: "Pergunta antes de tudo", off: "Desligada" })[k] || k }),
      cards("Cartas que ficaram para a pessoa, em partidas", "hand"),
      cards("Cartas desfeitas logo depois, em partidas", "undone"),
      cards("Cartas puladas, em partidas", "no"),
      cards("Cartas que a mesa mais resolveu, em partidas", "done"),
    ], `Uma carta que muita gente desfaz logo depois pode estar sendo resolvida errado. As cartas são contadas por mês (${months}) e só aparecem a partir de três partidas.`);
  }

  function tools({ counts: c }) {
    const rows = c.tool?.rows || [],
      inGame = c["game.tool"]?.rows || [];
    const unused = (kind, rows) => {
      const used = new Set(rows.map((r) => r.key)),
        names = Object.entries(LABELS[kind]).filter(([k]) => !used.has(k)).map(([, v]) => lower(v));
      return rows.length && names.length && h("p.st-text", null, upper(names.join(", ")) + ".");
    };
    const [never, neverInGame] = [unused("tool", rows), unused("gameTool", inGame)];
    return section("ferramentas", "Ferramentas", [
      list("No site", rows, { name: label("tool"), share: false, limit: 16, wide: true, note: "Cada uma conta uma vez por página aberta." }),
      list("Dentro da partida", inGame, { name: label("gameTool"), share: false, limit: 16, wide: true, note: "Cada uma conta uma vez por partida." }),
      list("Como agrupam as cartas da mesa", c["table.by"]?.rows, { name: label("by") }),
      list("Como ordenam as cartas da mesa", c["table.sort"]?.rows, { name: label("sort") }),
      never && block("Ninguém usou no site", never),
      neverInGame && block("Ninguém usou dentro da partida", neverInGame),
    ]);
  }

  const VITALS = {
    lcp: ["Aparecer o conteúdo", [2500, 4000], (v) => `${one.format(v / 1000)} s`],
    inp: ["Responder ao toque", [200, 500], (v) => `${number.format(v)} ms`],
    cls: ["Conteúdo pular de lugar", [0.1, 0.25], (v) => number.format(v)],
  };
  const LAST = { lcp: 6000, inp: 1000, cls: 0.5 };
  function health({ counts: c, speed }) {
    const spots = [...new Set(Object.keys(speed).map((k) => k.slice(4)))].sort();
    const place = (s) => {
      const [where, device] = s.split(":");
      return `${where === "app" ? "Mesa" : "Páginas"}, ${LABELS.device[device].toLowerCase()}`;
    };
    const cell = (m, spot) => {
      const s = speed[`${m}:${spot}`];
      if (!s) return h("td", null, NONE);
      const [, [good, poor], format] = VITALS[m],
        value = s.p75 === "+" ? Infinity : s.p75;
      const grade = value <= good ? ["good", "bom"] : value <= poor ? ["fair", "regular"] : ["bad", "ruim"];
      return h("td." + grade[0], { title: `${number.format(s.n)} medições` }, `${s.p75 === "+" ? `mais de ${format(LAST[m])}` : `até ${format(value)}`}, ${grade[1]}`);
    };
    if (!spots.length) empty.push("Velocidade");
    return section("saude", "Erros e velocidade", [
      list("Erros no navegador", c.error?.rows, { name: (k) => (k === "other" ? "Outro" : k), share: false }),
      spots.length &&
        block("Velocidade para 75% das visitas", h("div.table", null, h("table", null,
          h("thead", null, h("tr", null, h("td"), spots.map((s) => h("th", { scope: "col" }, place(s))))),
          h("tbody", null, Object.entries(VITALS).map(([m, [name]]) => h("tr", null, h("th", { scope: "row" }, name), spots.map((s) => cell(m, s))))),
        )), { wide: true, note: "Medido só em quem aceitou o aviso, com a régua do Google." }),
    ]);
  }

  function visits({ counts: c, active }) {
    const accepted = c.notice?.n || 0,
      reached = Object.fromEntries((c["visit.reached"]?.rows || []).map((r) => [r.key, r.n])),
      who = Object.fromEntries((c.visitor?.rows || []).map((r) => [r.key, r.n]));
    const share = (n) => (reached.opened ? ` (${percent.format((n || 0) / reached.opened)})` : "");
    if (!accepted && !reached.opened) empty.push("Visitas");
    const count = (n) => number.format(n || 0);
    return section("visitas", "Visitas de quem aceitou o aviso", [
      (accepted || reached.opened) &&
        facts("Visitas", [
          ["Aceitaram o aviso", count(accepted)],
          ["Visitas", count(reached.opened)],
          ["Importaram um deck", count(reached.import) + share(reached.import)],
          ["Chegaram ao PDF", count(reached.pdf) + share(reached.pdf)],
          ["Pessoas ativas em 7 dias", active["7"] == null ? NONE : count(active["7"])],
          ["Pessoas ativas em 30 dias", active["30"] == null ? NONE : count(active["30"])],
          ["Começaram uma partida", count(reached.game) + share(reached.game)],
          ["Páginas por visita", reached.opened ? one.format(average(c["visit.pages"])) : NONE],
          ["Tempo de visita", reached.opened ? duration(average(c["visit.minutes"]) * 60) : NONE],
        ]),
      list("Por dia, novas ou de volta", Object.keys(who).map((key) => ({ key, n: who[key] })), { name: (k) => (k === "new" ? "Primeira vez" : "Já tinha vindo") }),
      columns("Dias até voltar", ranges(c["visitor.return"]?.rows, [1, 3, 7, 14, 30, 60], " dias")),
      columns("Páginas por visita", ranges(c["visit.pages"]?.rows, [1, 2, 3, 5, 10, 20], " páginas")),
      columns("Minutos por visita", ranges(c["visit.minutes"]?.rows, [1, 3, 5, 10, 20, 40, 80], " minutos")),
      list("Caminho mais comum", c["visit.step"]?.rows, {
        name: (k) => k.split(">").map((s) => LABELS.step[s] || LABELS.tool[s] || s).join(" → "),
        total: c["visit.step"]?.n, share: false, limit: 12, wide: true,
      }),
      columns("Largura da janela, em pixels", ranges(
        c["visit.width"]?.rows.map((r) => (r.key === "9999" ? { ...r, key: "+" } : r)),
        [360, 480, 768, 1024, 1440, 1920, 2560], " pixels")),
      list("Tema", c["visit.theme"]?.rows, { name: (k) => (k === "dark" ? "Escuro" : "Claro") }),
      list("Tela de toque", c["visit.touch"]?.rows, { name: (k) => (k === "yes" ? "Com toque" : "Sem toque") }),
    ], "Só entra aqui quem aceitou, então o total de visitantes é maior. As visitas de um dia são somadas depois que ele termina.");
  }

  // In order of arrival. A few come with the numbers, and the button asks for the others.
  function people({ accounts: count, list }) {
    const title = "Quem criou conta";
    if (!count) return void empty.push(title);
    const when = (ms) => new Date(ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", "");
    // A narrow column breaks the address before the @.
    const address = (email) => (email ? email.split(/(?=@)/).flatMap((part, i) => (i ? [h("wbr"), part] : part)) : NONE);
    const row = (p) => h("tr", null,
      h("th", { scope: "row" }, address(p.email)), h("td.text", null, p.name || NONE), h("td", null, when(p.at)), h("td", null, number.format(p.decks)));
    const rows = h("tbody", null, list.map(row));
    async function showAll(e) {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        const all = (await get("/stats/accounts")).list;
        rows.replaceChildren(...all.map(row));
        rows.closest(".st-people").classList.add("all");
        const next = rows.children[list.length]?.firstElementChild;
        if (next) next.tabIndex = -1;
        next?.focus();
        button.remove();
      } catch {
        button.textContent = "Não carregou. Tentar de novo";
        button.disabled = false;
      }
    }
    return block(title, [
      h("div.table.st-people", null, h("table", null,
        h("thead", null, h("tr", null, ["E-mail", "Nome", "Chegou em", "Decks"].map((t) => h("th", { scope: "col" }, t)))),
        rows,
      )),
      h("div.st-under", null,
        count > list.length && h("button.quiet.st-more", { type: "button", onclick: showAll }, `Mostrar todos os ${number.format(count)}`),
        h("a", { href: "/api/account/stats/accounts.csv", download: true }, "Baixar lista em CSV")),
    ], { wide: true });
  }

  function server({ accounts: a, storage: s, first, now }) {
    const time = (ms) => new Date(ms).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");
    return section("servidor", "Contas e servidor", [
      a && facts("Contas", [
        ["Contas", number.format(a.accounts)],
        ["Criadas no período", number.format(a.created)],
        ["Com sessão aberta", number.format(a.signedIn)],
        ["Com deck guardado", number.format(a.withDecks)],
        ["Decks guardados", number.format(a.decks)],
        ["Links de decks da conta", number.format(a.accountLinks)],
        ["Links de quem não tem conta", number.format(a.links)],
      ]),
      a && people(a),
      facts("Estatísticas", [
        ["Primeiro dia contado", first ? fullDate(first) : NONE],
        ["Espaço usado", `${bytes(s.used)} de ${bytes(s.ceiling)}`],
        ["Linhas de contagem", number.format(s.counts)],
        ["Linhas de cartas", number.format(s.cards)],
        ["Passos de visitas guardados", number.format(s.steps)],
      ]),
      (s.cardData || s.disk) && facts("Servidor", [
        s.cardData && ["Banco de cartas atualizado", time(s.cardData)],
        s.disk && ["Disco livre", `${bytes(s.disk.free)} de ${bytes(s.disk.size)}`],
        ["Números lidos", time(now)],
      ]),
    ]);
  }
  const SECTIONS = [summary, arriving, pages, importing, pdfs, printing, games, solving, tools, health, visits, server];

  /* ---- The page before its numbers ---- */

  // The titles and the heights of the blocks, as they were the last time. No number of
  // the site is kept.
  const SHAPE = "proxy-mat-stats",
    USUAL = [
      ["chegadas", "De onde vêm"], ["paginas", "Páginas"], ["importacao", "Importação"], ["pdfs", "PDFs"], ["impressos", "O que imprimem"],
      ["partidas", "Partidas"], ["mesa-resolve", "O que a mesa resolve"],
      ["ferramentas", "Ferramentas"], ["saude", "Erros e velocidade"], ["visitas", "Visitas de quem aceitou o aviso"], ["servidor", "Contas e servidor"],
    ].map(([id, title]) => ({ id, title, blocks: Array.from({ length: 6 }, () => ["", 250, false]) }));
  function keepShape(drawn) {
    const shape = drawn.slice(1).map((s) => ({
      id: s.id,
      title: s.querySelector("h2").textContent,
      lead: s.querySelector(".st-lead")?.textContent || "",
      note: s.querySelector(":scope > .st-note")?.textContent || "",
      blocks: [...s.querySelectorAll(".st-block")].map((b) => [b.querySelector("h3").textContent, Math.ceil(b.offsetHeight), b.matches(".wide")]),
    }));
    try {
      localStorage.setItem(SHAPE, JSON.stringify(shape));
    } catch {}
  }
  function keptShape() {
    try {
      return JSON.parse(localStorage.getItem(SHAPE)) || USUAL;
    } catch {
      return USUAL;
    }
  }
  // A place lit like those of the cards on the other pages (src/ui/slots.js).
  function waiting(kind) {
    const place = h("span.slot." + kind);
    window.Slots?.wait(place);
    return place;
  }
  function drawPlaces() {
    const tiles = METRICS.map(([key, title]) =>
      h("div.st-tile", { "data-on": key === metric }, h("span", null, title), h("b", null, waiting("st-number")), h("small", null, "\u00a0")),
    );
    const plot = h("div.st-plot", null,
      h("div.st-legend", null, h("span.now", null, METRICS.find(([k]) => k === metric)[1])),
      h("div.st-chart", null, waiting("st-bars")),
      h("details.st-days", null, h("summary", null, "Ver em tabela")),
    );
    const sections = keptShape().map(({ id, title, lead, note, blocks }) =>
      h("section.st-section", { id }, h("h2", null, title), lead && h("p.st-lead", null, lead),
        h("div.st-grid", null, blocks.map(([name, tall, wide]) => {
          const place = block(name || "\u00a0", waiting("st-rows"), { wide });
          place.style.height = `${tall}px`;
          place.style.gridRowEnd = `span ${tall + 32}`;
          return place;
        })),
        note && h("p.st-note", { style: "visibility: hidden" }, note)),
    );
    const drawn = [summaryOf(tiles, state.from === state.to ? null : plot), ...sections];
    body.replaceChildren(...drawn);
    body.inert = true;
    drawContents(drawn);
  }
  const drawContents = (drawn) =>
    toc.replaceChildren(h("ul", null, drawn.map((s) => h("li", null, h("a", { href: "#" + s.id }, s.querySelector("h2").textContent)))));

  /* ---- Period and page ---- */

  const today = () => isoOf(Date.now());
  const last = (n) => () => [addDays(today(), 1 - n), today()];
  const PRESETS = {
    today: ["Hoje", last(1)],
    7: ["7 dias", last(7)],
    30: ["30 dias", last(30)],
    90: ["90 dias", last(90)],
    365: ["1 ano", last(365)],
    all: ["Tudo", () => [state.data?.first || today(), today()]],
  };
  const ORDER = ["today", "7", "30", "90", "365", "all"];
  const state = { preset: "30", from: "", to: "", data: null };
  // The period stays in the address, so reloading or keeping the page opens the same one.
  function readAddress() {
    const p = new URLSearchParams(location.search);
    const isDay = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v));
    const [a, b] = [p.get("from"), p.get("to")];
    if (ORDER.includes(p.get("period"))) state.preset = p.get("period");
    else if (isDay(a) && isDay(b) && a <= b) Object.assign(state, { preset: "", from: a, to: b });
  }
  function writeAddress() {
    const p = new URLSearchParams(state.preset ? { period: state.preset } : { from: state.from, to: state.to });
    history.replaceState(null, "", `${location.pathname}?${p}`);
  }
  function chosen() {
    if (state.preset) [state.from, state.to] = PRESETS[state.preset][1]();
    return { from: state.from, to: state.to };
  }

  async function get(path) {
    const response = await fetch("/api/account" + path, { signal: AbortSignal.timeout(30000) });
    if (response.ok) return response.json();
    throw Object.assign(Error("HTTP " + response.status), { status: response.status });
  }

  const status = h("p.st-state", { role: "status" }),
    body = h("div.st-body"),
    toc = h("nav.toc.st-toc", { "aria-label": "Nesta página" }),
    presets = h("div.st-presets", { role: "group", "aria-label": "Período" }, ORDER.map((id) => h("button", { type: "button", "data-period": id, onclick: () => choose(id) }, PRESETS[id][0]))),
    from = h("input", { type: "date", "aria-label": "De", onchange: pickDates }),
    to = h("input", { type: "date", "aria-label": "Até", onchange: pickDates }),
    csv = h("a", { download: true }, "Baixar CSV"),
    bar = h("div.st-bar", null, presets, h("div.st-dates", null, from, h("span", null, "até"), to), h("div.st-actions", null, h("button.quiet", { type: "button", onclick: () => load() }, "Atualizar"), csv));

  function choose(preset) {
    state.preset = preset;
    load();
  }
  function pickDates() {
    if (!from.value || !to.value) return;
    const [a, b] = [from.value, to.value].sort();
    Object.assign(state, { preset: "", from: a, to: b });
    load();
  }
  function showPeriod() {
    const range = chosen();
    for (const b of presets.children) b.setAttribute("aria-pressed", String(b.dataset.period === state.preset));
    from.value = range.from;
    to.value = range.to;
    from.max = to.max = today();
    csv.href = `/api/account/stats.csv?${new URLSearchParams(range)}`;
  }

  function draw(data) {
    heights.disconnect();
    state.data = data;
    preconNames = data.precons.names;
    empty = [];
    // Before the first visit there is only the server to talk about.
    const drawn = (data.first ? SECTIONS : [summary, server]).map((build) => build(data));
    body.replaceChildren(...drawn);
    body.inert = false;
    drawContents(drawn);
    // Once the page is laid out.
    if (data.first) requestAnimationFrame(() => keepShape(drawn));
  }
  // The numbers take their places in the same short fade of one page to the next.
  function arrive(data) {
    if (state.data || !document.startViewTransition) return draw(data);
    return document.startViewTransition(() => draw(data)).updateCallbackDone;
  }

  let turn = 0,
    readAt = 0;
  async function load() {
    const mine = ++turn;
    showPeriod();
    writeAddress();
    body.setAttribute("aria-busy", "true");
    if (!state.data) {
      drawPlaces();
      status.replaceChildren(h("span.st-hidden", null, "Carregando…"));
    }
    try {
      const data = await get(`/stats?${new URLSearchParams(chosen())}`);
      if (mine !== turn) return;
      // "Tudo" only knows where to start after the first answer.
      const first = !state.data && state.preset === "all" && data.first && data.first < data.range.from;
      readAt = Date.now();
      await arrive(data);
      status.textContent = data.first ? "" : "A contagem já está ligada, mas ainda não registrou nenhuma visita.";
      if (first) return load();
    } catch (error) {
      if (mine !== turn) return;
      // Signed out meanwhile: from here on the address does not exist.
      if (error.status === 401 || error.status === 404) return location.reload();
      if (!state.data) body.replaceChildren();
      status.replaceChildren(
        state.data ? "Não deu para atualizar. Os números abaixo são os da última leitura. " : "Os números não carregaram. ",
        h("button.quiet", { type: "button", onclick: () => load() }, "Tentar de novo"),
      );
    }
    body.removeAttribute("aria-busy");
  }

  function start() {
    // Keeps the session from expiring, as on the start page.
    get("").catch(() => {});
    readAddress();
    root.replaceChildren(h("div.guide.st-guide", null, toc, h("div.st-main", null, h("h1", null, "Números do site"), bar, status, body)));
    load();
    // Coming back to the tab after a while reads them again.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - readAt > 300000) load();
    });
  }
  start();
})();
