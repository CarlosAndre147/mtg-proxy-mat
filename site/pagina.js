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
    texto: simples(li.textContent),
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
        (!f.a || f.a === a) &&
        termos.every((t) => texto.includes(t));
      li.hidden = !serve || ++achados > limite;
    }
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
