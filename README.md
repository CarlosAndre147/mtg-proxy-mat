# Proxy Table

Aplicação publicada: **https://proxy-table.carlosandrealmeida.dev/**

Versão independente do [MtG Proxy Printer de Bastien Pasdeloup](https://github.com/BastienPasdeloup/MtG-Proxy-Printer), mantendo JavaScript, HTML/CSS, Scryfall e jsPDF.

## Nossa versão

- Adicione vários decks e escolha quais entram no PDF. Edite os nomes e a ordem na sessão.
- O próximo deck preenche os espaços restantes da folha; a margem identifica os decks e as posições.
- A4: 9 cartas por folha. A3: 16 cartas por folha. Letter também disponível. As cartas mantêm 62 × 87 ou 63 × 88 mm.
- Escolha uma coleção das cartas e aplique aos decks selecionados. As versões indisponíveis permanecem intactas e aparecem no relatório de cada deck.
- Precons são comparados com um catálogo de 1.691 produtos físicos do MTGJSON. Apenas correspondência exata e única recebe aplicação automática. Candidatos, diferenças e impressões ausentes ficam visíveis. O idioma escolhido é respeitado.
- Filtros de impressão: todas as cartas, sem terrenos básicos ou sem nenhum terreno. A composição original permanece intacta. Se qualquer face de uma carta for terreno, o filtro a considera terreno.
- Escolha somente frente, ambas as faces em posições separadas ou impressão duplex. Tokens carregados são opcionais.
- A sessão e o formulário são salvos automaticamente no IndexedDB deste navegador. A biblioteca permite salvar decks individuais, reabrir para editar e adicionar a outras sessões; também há cinco sessões recentes.
- “Compartilhar decks selecionados” cria um link com as impressões exatas, quantidades, idioma e textos personalizados. Um amigo abre o link e escolhe mesclar ou substituir sua sessão. Quem recebe fica com uma cópia independente.
- O link de compartilhamento pode ser curto (`/#d=…`), com os dados guardados no servidor e apagados depois de 180 dias sem uso, ou longo, com tudo no fragmento da URL. Quem receber o link pode ler o deck. A importação consulta o Scryfall novamente para recuperar as imagens.
- Seleções grandes usam “Exportar backup” e “Importar link ou arquivo” com JSON. A exportação inclui todos os decks da sessão, inclusive os desmarcados.
- O botão de reset limpa a sessão atual, mantendo os decks salvos e uma cópia recente. Limpar os dados do navegador apaga o armazenamento local: use backups para guardá-los fora desse dispositivo.

Use sempre o domínio principal da aplicação: o armazenamento é separado por navegador, perfil e domínio.

## Desenvolvimento

Node.js 22.13 ou superior (o banco usa `node:sqlite`; a imagem usa o 26).

```sh
npm ci
npm start
npm test
npm run build
```

`npm start` serve a árvore crua e a API em `http://127.0.0.1:4173`, com o banco em `.dados/`. Sem o sharp instalado a nitidez responde `null` e o resto funciona. `npm test` não usa a internet.

`npm run build` monta `public/` a partir do `index.html`: junta e reduz os scripts e o CSS sem renomear identificadores, põe o hash no nome e grava um `.gz` ao lado. A biblioteca jsPDF 2.5.1 está em `vendor/`, com sua licença preservada no cabeçalho.

## Servidor

`server/` entrega os arquivos e uma API pequena no mesmo endereço.

| Rota | O que faz |
|---|---|
| `GET /api/saude` | responde `{"ok":true}` |
| `GET /api/deck?url=` | lê um deck do Archidekt, do MTGTop8 ou do CubeCobra. O endereço recebido não é buscado: sai dele só o identificador |
| `POST /api/nitidez` | mede a nitidez dos scans do Scryfall pelos ids e guarda o resultado |
| `POST /api/links`, `GET /api/links/<id>` | links curtos |
| `/api/conta…` | login com o Google, decks da conta e links que acompanham o deck |

Há limite por IP (cabeçalho `CF-Connecting-IP`), e o log não registra deck nem IP. O Moxfield recusa pedidos de servidor e não é contornado: a tela pede a lista exportada.

A medida de nitidez e o limiar estão explicados em `server/sharpness.cjs`. `node scripts/calibrar-nitidez.mjs` repete a conferência em cartas reais.

### Contas

O login é opcional: sem ele os decks ficam no navegador, como sempre. Quem entra tem os decks da biblioteca copiados para a conta, e eles aparecem em qualquer aparelho com o mesmo login. As regras estão em `account-sync.js`. Um deck mudado em dois lugares ao mesmo tempo vira dois decks, e uma edição vale mais do que uma exclusão. O link compartilhado por quem tem conta mostra o deck como ele está na hora.

Do Google o servidor guarda o identificador da conta e o primeiro nome. Ele precisa de `SITE_ORIGEM`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`; os dois últimos ficam em `google.env`, ao lado do `compose.yml` na VPS e fora do git. Sem eles o botão de entrar não aparece. No Google Cloud, o endereço de volta autorizado é `<SITE_ORIGEM>/api/conta/volta`.

`infra/copia.sh` leva links, contas e decks todo dia para o Postgres que tem backup fora da máquina, e `copia.sh voltar` os devolve.

## Precons

`npm run update-precons` atualiza o catálogo de produtos físicos do MTGJSON em `data/`: um índice para a busca, um de assinaturas para a identificação automática e um arquivo por precon, baixado só quando é usado. Produtos digitais e conjuntos de terrenos ficam de fora. O workflow `precons.yml` faz isso toda segunda, comita no `main` se algo mudou e chama a publicação.

## Publicação

O site roda num contêiner Node na VPS, atrás do túnel do Cloudflare. Cada push no `main` passa pelos testes, monta a imagem e a guarda no GHCR (`.github/workflows/publicar.yml`). A VPS procura uma imagem nova a cada 2 minutos e troca sozinha. Se a nova não subir, ela volta para a anterior.

Os arquivos de `infra/` ficam em `/opt/proxy-table` na VPS e são copiados à mão quando mudam. Os links curtos e as medidas ficam no volume `proxy-table_dados`. Todo dia às 6h30 UTC o `proxy-table-copia.timer` leva os links para o banco `proxy_table`, no Postgres do Skulled, que tem backup fora da máquina. Se o volume se perder, `sudo bash /opt/proxy-table/copia.sh voltar` devolve os links.

O endereço antigo era `proxy-table.vercel.app`. Os decks salvos nele ficam presos àquele domínio, e para trazê-los é preciso usar “Exportar backup” lá e “Importar link ou arquivo” aqui.

## Verificação

Os testes cobrem paginação, filtros, composição e artes dos precons, preservação de impressões, dados compartilhados, limites de importação e limpeza de campos internos. Também foram exercitados em navegador: importação de dois decks, PDFs A4/A3, biblioteca, reload, compartilhamento, mesclagem, personalizações e restauração de precon.

## Documentação do projeto original

As instruções abaixo descrevem a base original. Nesta versão, prevalecem os controles e comportamentos documentados acima.

A static web app to print Magic: The Gathering proxies from a decklist, hosted on GitHub Pages:
**https://bastienpasdeloup.github.io/MtG-Proxy-Printer/**

## Usage

1. Paste a **Moxfield** (`moxfield.com/decks/…`), **Archidekt** (`archidekt.com/decks/…`), **MTGTop8**
   (`mtgtop8.com/event?e=…&d=…`) or **CubeCobra** URL and/or paste a plain-text decklist (both load together when both are given). With no input at all,
   **Load Cards** offers to start an empty deck built card by card with the "+" tile.
   A CubeCobra address may be either a drafted deck (`cubecobra.com/cube/deck/…`) or a whole cube
   (`cubecobra.com/cube/overview/…`, `/cube/list/…`, …). A deck belongs to a draft with one seat per
   drafter: the first seat is loaded, and `?seat=N` appended to the URL picks another one.
2. Pick a **card language** (it starts on the interface language, see below), and choose whether to
   include the sideboard, the "Considering" board and the **tokens** (and emblems)
   created by the deck's cards (excluded by default — they appear in their own category at the
   end of the grid, translated like any other card, and disappear automatically when their last
   producing card is removed). Including tokens also brings the **game-aid helper cards** the deck
   calls for: City's Blessing (ascend), The Monarch, the dungeons and their reward tokens
   (venture / initiative), Start Your Engines!, Energy Reserve ({E}) and a Storm counter card.
   Whatever this setting, the token category is always shown, with its own **+** tile to add
   tokens, emblems or game aids by hand (see step 3).
   The "Considering" board is read from Moxfield, from Archidekt's *Maybeboard* and from a
   CubeCobra cube's *Maybeboard* (a CubeCobra deck has a sideboard instead).
   The **Sideboard** and **Considering** dropdowns are only shown when the deck actually has such a
   board: shortly after a deck URL is entered (or a list is pasted) the decklist is read in the
   background — that same read is reused by **Load Cards**, so nothing is fetched twice. Until then
   (and with nothing entered) only **Tokens** is offered, which is always available since tokens are
   not a board of the deck but are created by its own cards.
   For Moxfield, Archidekt and CubeCobra decks (all of which give the printing of each card), a **Preferred version**
   dropdown chooses between keeping the exact printings from the deck page (same artworks, more
   text-overlay translations) or swapping to printings in the chosen language when the deck page's
   one was never printed in it (default).
   The **Translator** and **Preferred version** dropdowns only appear when the card language is not
   English: with English cards there is nothing to translate and the deck page's own printings
   (hence its artworks) are used as they are.
3. Click **Load Cards** — card images are fetched from [Scryfall](https://scryfall.com) in the chosen language.
   A **+** tile at the end of the grid lets you add extra cards by name (with autocompletion),
   typed in English or in the card language: suggestions mix both (localized names show their
   English name alongside), and a localized name resolves to its card ("Foudre" → Lightning Bolt).
   Adding a card already in the list creates a second entry on a **different printing** (so you get
   two artworks); if you instead pick a printing another copy already uses, the version picker flags it
   (⚠, "already added" in its tooltip) and selecting it merges the two copies back into one.
   The token category has its own **+** tile: type a token name (autocompleted among tokens,
   emblems and dungeons, in English or in the card language — since tokens are hardly ever printed
   in other languages, localized names come from the app's own creature-type and game-aid
   vocabulary, e.g. "Soldat" → Soldier) and, when several tokens share it (there are a dozen "Soldier" tokens),
   pick the right one from their thumbnails.
   Every thumbnail, in both pickers, carries the badge the card will get once picked (✓, **T**,
   **MT** or **EN**, see the legend): telling official translations from machine ones only needs
   a dry run of the translation, nothing is machine-translated before a version is chosen. Tokens added this way stay in the list even when no
   card producing them is left.
4. Adjust the deck: remove cards, change quantities, pick another printing with the version button
   under each card — it opens the thumbnails of the chosen language's printings and the English
   ones (translated on the fly when selected), sorted by release date (double-faced cards flip with the arrows
   button at the bottom right of the image). Translated cards show a pencil cursor — click the
   card to edit its name, type line and text manually (only the fields painted on that card
   are offered).
5. Click **Generate Proxies** — downloads a PDF with 9 cards per page, with the
   cards' rounded corners squared off for a clean cut. The bottom corners are always black (white on
   white-bordered cards); the top corners take the color of the border right next to them (black,
   white, or the artwork's color on full-art frames) so they blend in. The **Print settings** box
   under the card grid, next to the button, sets what is printed (all remembered in the browser):
   - **Paper**: A4 (default) or US Letter. The 3 × 3 grid stays centered on either; on Letter the
     cut marks are shortened to keep clear of the narrower top and bottom margins.
   - **Card size**: 62 × 87 mm (default), slightly under a real card so the proxy slides into
     *perfect fit* inner sleeves, or 63 × 88 mm, the size of a real Magic card.
   - **Cut lines** (on by default): cut marks around the grid and thin grey lines between adjacent
     cards.
   - **Card backs** (off by default): each page of cards is followed by its page of backs, to print
     double-sided **flipping on the long edge** — the backs are mirrored left ↔ right so each one
     lands behind its card. Cards get the regular Magic back, double-faced cards their other face
     (no cut lines are drawn on the backs, where a slight misalignment would show them).
   Without card backs, if the deck contains double-sided cards, you are asked whether to print their
   backs as separate cards. Print at **100% scale** (no "fit to page").
   Every dialog can be dismissed with its **✕** or the **Escape** key, which cancels the action
   (dismissing the double-sided question generates no PDF at all).

Nothing is stored server-side — the app has no backend and keeps everything in the page, so it warns
before you leave once a deck is loaded.

## Interface language

The interface itself is available in the same eleven languages as the cards (English, French, German,
Italian, Spanish, Portuguese, Japanese, Korean, Russian, Simplified and Traditional Chinese). Pick one
with the **flag button** at the top right, next to *Report issue*; it is remembered in the browser's
local storage. On a first visit the browser's preferred language is used when it is one of the eleven,
and English otherwise. The **card language** follows the interface language, until you pick one
yourself in its dropdown — from then on the two are independent.

Translations live in `i18n.js` (`STRINGS[lang]`, one flat key → string map per language, falling back
to English for any missing key). Static markup is annotated with `data-i18n` / `data-i18n-html` /
`data-i18n-title` / `data-i18n-placeholder`; strings built in JS go through `t("key", { placeholders })`.
Adding a language means adding an entry to `UI_LANGS` and a block to `STRINGS`.

## Language fallback

Every card ends up in the chosen language:

- If the card exists in the chosen language, a scan of a real printing is used, preferring
  classic-frame versions over promos/showcase/Universes Beyond (green ✓ badge). Scans are
  verified: when Scryfall wrongly attached the English image to a localized print (it happens),
  the app detects it by comparing the text box with the English scan pixel-wise and applies
  the translation overlay instead.
- Otherwise the English scan is used and its **name, type line and text box** are repainted with the
  translation. Each repainted box picks up the color of the frame area it covers (a dark title bar
  gets a dark box with light text, not a cream rectangle). The translation is resolved in this order:
  1. official printed text from Scryfall's localized print data (blue **T** badge),
  2. official Gatherer translations via api.magicthegathering.io (blue **T** badge),
  3. machine translation — an MtG-aware AI translator (default), Google Translate, Microsoft Translator or MyMemory, selectable in the UI —
     with official type-word vocabulary (orange **MT** badge).
- Split cards, adventure cards, planeswalkers, sagas and tokens/emblems get dedicated overlay
  layouts (split cards are shown rotated; planeswalkers keep their loyalty count visible; sagas
  translate the reminder and chapter text in the left column). Old (pre-2003) frames get their own
  geometry too. Cards with other non-standard frames (classes, flip cards…) keep the English scan
  when no localized print exists (gray **EN** badge) — the overlay geometry would not match.

## Low-resolution scans

Some printings only exist as a low-resolution scan on Scryfall. Those would print blurry, so they
are automatically enhanced — sharpened at native resolution (a fine + a wider unsharp mask, aimed at
the small rules text), **upscaled 3×**, then sharpened again — and flagged with a purple **HD** badge
under the language badge. Click the badge to switch back to the original image (**LR**), and again to
re-enhance it.

Some scans (notably old French dual lands) show the card inset on a solid colored background instead
of bleeding to the edge; that thin colored border is detected and cropped away so the card fills the
image (black/white borders and full-art edges are left alone).

## Technical notes

- The original is pure static HTML/CSS/JS, with no build step and no backend. `i18n.js` must be loaded before `app.js`. PDF generation via [jsPDF](https://github.com/parallax/jsPDF).
- Scryfall's API is called directly from the browser (CORS-enabled), and so is CubeCobra's public
  cube API (`/cube/api/cubeJSON/…`). In this version Archidekt, MTGTop8 and CubeCobra's deck
  exports are read by our own server, and Moxfield decks have to be pasted as a list.

## Legal

Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards.
Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
Card data and images courtesy of Scryfall.
