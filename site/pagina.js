// As páginas funcionam sem isto; aqui ficam a conta já aberta, a escolha do
// idioma e a busca nos precons.
(() => {
  const all = (s) => document.querySelectorAll(s);
  const guardar = (lang) => {
    try {
      localStorage.setItem("mtg-proxy-ui-lang", lang);
    } catch {}
  };
  let inicial = "";
  try {
    inicial = localStorage.getItem("proxy-table-account") || "";
  } catch {}
  if (inicial) {
    for (const node of all('[data-account="enter"]')) node.hidden = true;
    for (const node of all('[data-account="home"]')) {
      node.hidden = false;
      node.firstElementChild.textContent = inicial;
    }
  }
  // Quantos decks estão na mesa, ao lado do nome dela.
  let decks = 0;
  try {
    decks = Number(localStorage.getItem("proxy-table-has-decks")) || 0;
  } catch {}
  if (decks) for (const node of all("[data-table-count]")) node.textContent = decks;
  for (const link of all(".site-footer a[hreflang]"))
    link.addEventListener("click", () => guardar(link.hreflang));
  for (const select of all("select[data-languages]"))
    select.addEventListener("change", () => {
      guardar(select.value);
      location.href = select.selectedOptions[0].dataset.href;
    });

  // A4 ou A3: folhas e preço de cada uma. Os preços são os mesmos da mesa.
  const balanca = document.querySelector("[data-math]");
  if (balanca) {
    const T = JSON.parse(balanca.dataset.math),
      CHAVE = "proxy-table.print-prices.v1",
      CABE = { a4: 9, a3: 18 },
      form = balanca.querySelector("form"),
      plural = new Intl.PluralRules(T.tag),
      numero = new Intl.NumberFormat(T.tag, { maximumFractionDigits: 2 }),
      dinheiro = new Intl.NumberFormat(
        T.tag,
        T.real
          ? { style: "currency", currency: "BRL" }
          : { minimumFractionDigits: 2, maximumFractionDigits: 2 },
      ),
      por = (texto, x) => texto.replace("{x}", x).replace("{paper}", x),
      // Centavos, ou nada enquanto o campo não tem um preço.
      preco = (nome) => {
        const texto = form[nome].value.trim(),
          bom = /^\d+(?:[.,]\d{1,2})?$/.test(texto);
        form[nome].setAttribute("aria-invalid", String(!!texto && !bom));
        return bom ? Math.round(+texto.replace(",", ".") * 100) : null;
      };
    const refazer = () => {
      const cartas = Math.floor(+form.cards.value) || 0,
        p = { a4: preco("a4"), a3: preco("a3") },
        n = {},
        total = {};
      form.cards.setAttribute("aria-invalid", String(!(cartas > 0)));
      if (!(cartas > 0)) return;
      for (const papel of ["a4", "a3"]) {
        n[papel] = Math.ceil(cartas / CABE[papel]);
        total[papel] = p[papel] == null ? null : n[papel] * p[papel];
        const lugar = balanca.querySelector(`[data-paper="${papel}"]`),
          tem = total[papel] != null;
        lugar.querySelector("[data-sheets]").textContent = (
          T.folhas[plural.select(n[papel])] || T.folhas.other
        ).replace("{n}", n[papel]);
        lugar.querySelector("[data-total]").textContent = tem
          ? dinheiro.format(total[papel] / 100)
          : "";
        lugar.querySelector("[data-each]").textContent = tem
          ? por(T.each, dinheiro.format(total[papel] / cartas / 100))
          : "";
      }
      const dois = total.a4 != null && total.a3 != null,
        melhor = !dois
          ? null
          : total.a4 === total.a3
            ? "tie"
            : total.a4 < total.a3
              ? "a4"
              : "a3";
      for (const lugar of balanca.querySelectorAll(".math-paper"))
        lugar.classList.toggle("is-best", lugar.dataset.paper === melhor);
      balanca.querySelector(".math-say p").textContent =
        melhor === "tie"
          ? T.tie
          : melhor
            ? T.wins
                .replace("{paper}", melhor.toUpperCase())
                .replace("{x}", dinheiro.format(Math.abs(total.a4 - total.a3) / 100))
            : p.a4 != null
              ? por(T.below, dinheiro.format(total.a4 / n.a3 / 100))
              : p.a3 != null
                ? por(T.above, dinheiro.format(total.a3 / n.a4 / 100))
                : por(T.times, numero.format(n.a4 / n.a3));
      const papel = melhor === "a4" ? "a4" : "a3",
        ir = balanca.querySelector(".action");
      ir.textContent = T.make.replace("{paper}", papel.toUpperCase());
      ir.hash = "table&paper=" + papel;
    };
    try {
      const guardados = JSON.parse(localStorage.getItem(CHAVE) || "{}");
      for (const papel of ["a4", "a3"])
        if (guardados[papel] >= 0 && guardados[papel] <= 1e6)
          form[papel].value = Number(guardados[papel])
            .toFixed(2)
            .replace(".", (1.5).toLocaleString(T.tag)[1]);
    } catch {}
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", () => {
      refazer();
      const vale = (papel) => {
        const centavos = preco(papel);
        return centavos == null ? null : centavos / 100;
      };
      try {
        localStorage.setItem(CHAVE, JSON.stringify({ a4: vale("a4"), a3: vale("a3") }));
      } catch {}
    });
    refazer();
  }

  // O deck que saiu em mais de uma versão troca as cartas, o que vai para a mesa
  // e a data. A escolhida fica no endereço.
  const versoes = [...all('.versions input')];
  if (versoes.length) {
    const vestir = (n) => {
      const { href, line } = versoes[n].dataset;
      versoes[n].checked = true;
      for (const el of all("[data-cards]")) {
        const id = el.dataset.cards.split(" ")[n];
        el.dataset.card = id;
        for (const img of el.querySelectorAll("img"))
          img.src = img.src.replace(/\/.\/.\/[0-9a-f-]{36}/, `/${id[0]}/${id[1]}/${id}`);
      }
      document.querySelector(".deck-say .action").href = href;
      document.querySelector(".deck-say .deck-from").textContent = line;
    };
    const doLink = () => Math.max(0, versoes.findIndex((v) => "#" + v.value === location.hash));
    for (const [n, v] of versoes.entries())
      v.addEventListener("change", () => {
        history.replaceState(history.state, "", n ? "#" + v.value : location.pathname + location.search);
        vestir(n);
      });
    addEventListener("hashchange", () => vestir(doLink()));
    if (doLink() || !versoes[0].checked) vestir(doLink());
  }

  // O nome de cada carta da página mostra a carta: ao lado, com o mouse em
  // cima, e grande, com um clique ou um toque.
  const visor = document.getElementById("card-view");
  if (visor) {
    const nome = (el) => el.lastChild.alt || el.lastChild.textContent.trim();
    const foto = (id, tamanho, lado = "front") =>
      `https://cards.scryfall.io/${tamanho}/${lado}/${id[0]}/${id[1]}/${id}.jpg`;
    const por = (onde, src, alt) => {
      const img = new Image();
      img.alt = alt;
      img.draggable = false;
      img.src = src;
      onde.replaceChildren(img);
    };

    const ao = document.createElement("div");
    ao.className = "card-peek";
    ao.popover = "manual";
    visor.before(ao);
    let sobre = null;
    const esconder = () => {
      sobre = null;
      if (ao.matches(":popover-open")) ao.hidePopover();
    };
    document.addEventListener("pointerover", (e) => {
      const el = e.pointerType === "mouse" && e.target.closest?.(".cards [data-card]");
      if (el === sobre) return;
      if (!el) return esconder();
      sobre = el;
      por(ao, foto(el.dataset.card, "normal"), "");
      ao.showPopover();
      const r = el.getBoundingClientRect(),
        { offsetWidth: w, offsetHeight: h } = ao,
        direita = r.right + 14;
      ao.style.left =
        (direita + w + 8 <= document.documentElement.clientWidth ? direita : Math.max(8, r.left - w - 20)) + "px";
      ao.style.top =
        Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) + "px";
    });
    document.addEventListener("scroll", esconder, { passive: true });
    document.documentElement.addEventListener("pointerleave", esconder);

    const vaga = visor.querySelector(".card-view-slot"),
      virar = visor.querySelector("[data-turn]");
    let fila = [],
      atual = 0,
      verso = false;
    const mostrar = () => {
      const el = fila[atual];
      por(vaga, foto(el.dataset.card, "large", verso ? "back" : "front"), nome(el));
      document.getElementById("card-view-name").textContent = nome(el);
      virar.hidden = !("back" in el.dataset);
      for (const b of visor.querySelectorAll("[data-step]"))
        b.style.visibility = fila.length > 1 ? "" : "hidden";
      for (const d of [1, -1])
        new Image().src = foto(fila.at((atual + d) % fila.length).dataset.card, "large");
    };
    const andar = (d) => {
      atual = (atual + d + fila.length) % fila.length;
      verso = false;
      mostrar();
    };
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-card]");
      if (!el) return;
      esconder();
      fila = [...el.closest("section, .deck-art").querySelectorAll("[data-card]")];
      atual = fila.indexOf(el);
      verso = false;
      mostrar();
      visor.showModal();
    });
    for (const b of visor.querySelectorAll("[data-step]"))
      b.addEventListener("click", () => andar(Number(b.dataset.step)));
    virar.addEventListener("click", () => {
      verso = !verso;
      mostrar();
    });
    visor.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) andar(d);
    });
    // Fora do cartão fecha, também onde o navegador não conhece closedby.
    visor.addEventListener("click", (e) => {
      const r = visor.getBoundingClientRect();
      if (e.target === visor && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right))
        visor.close();
    });
    let toque = null;
    vaga.addEventListener("pointerdown", (e) => (toque = e.pointerType === "mouse" ? null : e.clientX));
    vaga.addEventListener("pointerup", (e) => {
      const d = toque === null ? 0 : e.clientX - toque;
      toque = null;
      if (Math.abs(d) > 40) andar(d < 0 ? 1 : -1);
    });
    // Ao fechar, a página fica na carta em que a pessoa parou.
    visor.addEventListener("close", () => fila[atual]?.focus());
  }

  // A lista de precons. O que foi escolhido fica no endereço, para voltar de um
  // deck, trocar de tema ou mandar para alguém com os mesmos filtros.
  const form = document.getElementById("precon-form");
  if (!form) return;
  const LEVA = 24;
  const $ = (id) => document.getElementById(id);
  const simples = (s) =>
    s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").toLowerCase();
  const itens = [...all(".finder-results .precon-list > li")].map((li) => ({
    li,
    texto: simples(`${li.textContent} ${li.dataset.v || ""}`),
    ...li.dataset,
  }));
  const mais = $("precon-more"),
    conta = $("precon-count");
  let limite = LEVA;
  const lido = () => {
    const dados = new FormData(form);
    return {
      q: (dados.get("q") || "").trim(),
      c: dados.getAll("c").join(""),
      n: dados.getAll("n").join(""),
      a: dados.get("a") || "",
    };
  };
  function filtrar() {
    const f = lido(),
      termos = simples(f.q).split(/\s+/).filter(Boolean);
    let achados = 0;
    for (const { li, texto, c, n, a } of itens) {
      const serve =
        [...f.c].every((cor) => c.includes(cor)) &&
        (!f.n || (n && f.n.includes(n))) &&
        (!f.a || a.split(" ").includes(f.a)) &&
        termos.every((t) => texto.includes(t));
      li.hidden = !serve || ++achados > limite;
    }
    for (const ano of all(".precon-year")) ano.hidden = !ano.querySelector("li:not([hidden])");
    form.parentElement.classList.toggle("one-year", !!f.a);
    conta.textContent =
      achados === 1 ? conta.dataset.one : conta.dataset.text.replace("{n}", achados);
    $("precon-none").hidden = achados > 0;
    mais.hidden = achados <= limite;
    mais.textContent = mais.dataset.text.replace("{n}", Math.min(LEVA, achados - limite));
    const busca = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString(),
      fim = busca ? "?" + busca : "";
    $("precon-clear").hidden = !busca;
    history.replaceState(history.state, "", location.pathname + fim);
    for (const link of all("[data-theme-link]")) link.search = fim;
  }
  function doEndereco() {
    const vem = new URLSearchParams(location.search);
    form.q.value = vem.get("q") || "";
    for (const nome of ["c", "n"])
      for (const caixa of form.querySelectorAll(`[name="${nome}"]`))
        caixa.checked = (vem.get(nome) || "").includes(caixa.value);
    form.a.value = vem.get("a") || "";
    if (form.a.selectedIndex < 0) form.a.value = "";
  }
  const mudou = () => {
    limite = LEVA;
    filtrar();
  };
  form.addEventListener("input", mudou);
  $("precon-clear").addEventListener("click", () => {
    history.replaceState(history.state, "", location.pathname);
    doEndereco();
    mudou();
    form.q.focus();
  });
  mais.addEventListener("click", () => {
    const primeiro = itens.filter(({ li }) => !li.hidden).length;
    limite += LEVA;
    filtrar();
    itens.filter(({ li }) => !li.hidden)[primeiro]?.li.firstElementChild.focus({ preventScroll: true });
  });
  // No celular os filtros começam fechados, com a lista à vista.
  if (matchMedia("(max-width: 760px)").matches && !location.search)
    form.querySelector("details").open = false;
  // Voltar de um deck mantém quantos já estavam à mostra.
  try {
    limite = Number(sessionStorage.getItem("precons:" + location.pathname)) || LEVA;
    addEventListener("pagehide", () =>
      sessionStorage.setItem("precons:" + location.pathname, limite),
    );
  } catch {}
  doEndereco();
  filtrar();
})();
