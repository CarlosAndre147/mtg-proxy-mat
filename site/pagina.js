// As páginas funcionam sem isto; aqui ficam a conta já aberta, a escolha do
// idioma e a busca nos precons.
"use strict";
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

  const filtro = document.getElementById("precon-filter");
  if (!filtro) return;
  const simples = (s) =>
    s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "").toLowerCase();
  const sets = [...all(".set")].map((set) => ({
    set,
    nome: simples(set.querySelector("h2").textContent),
    itens: [...set.querySelectorAll("li")].map((li) => [li, simples(li.innerText || li.textContent)]),
  }));
  const filtrar = () => {
    const termos = simples(filtro.value).split(/\s+/).filter(Boolean);
    let achou = false;
    for (const { set, nome, itens } of sets) {
      let algum = false;
      for (const [li, texto] of itens) {
        li.hidden = !termos.every((t) => texto.includes(t) || nome.includes(t));
        algum ||= !li.hidden;
      }
      set.hidden = !algum;
      achou ||= algum;
    }
    document.getElementById("precon-none").hidden = achou;
  };
  filtro.addEventListener("input", filtrar);
  // Voltar de um deck traz o campo preenchido.
  if (filtro.value) filtrar();
  addEventListener("pageshow", () => filtro.value && filtrar());
})();
