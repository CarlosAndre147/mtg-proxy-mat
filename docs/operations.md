# Como o site funciona por dentro

## Desenvolvimento

Node.js 22.13 ou superior (o banco usa `node:sqlite`; a imagem usa o 26).

```sh
npm ci
npm start
npm test
npm run build
```

`npm start` serve a árvore crua e a API em `http://127.0.0.1:4173`, com o banco em `.data/`. Sem o sharp instalado a nitidez responde `null` e o resto funciona. `npm test` não usa a internet.

`npm run build` monta `public/` a partir do `index.html`: junta e reduz os scripts e o CSS sem renomear identificadores, põe o hash no nome e grava um `.gz` ao lado. A biblioteca jsPDF 2.5.1 está em `vendor/`, com sua licença preservada no cabeçalho.

## Servidor

`server/` entrega os arquivos e uma API pequena no mesmo endereço.

| Rota | O que faz |
|---|---|
| `GET /api/health` | responde `{"ok":true}` |
| `GET /api/deck?url=` | lê um deck do Archidekt, do MTGTop8 ou do CubeCobra. O endereço recebido não é buscado: sai dele só o identificador |
| `POST /api/cards/collection`, `POST /api/cards/printings`, `GET /api/cards/named` | as cartas do Scryfall, respondidas do banco daqui |
| `POST /api/sharpness` | mede a nitidez dos scans do Scryfall pelos ids e guarda o resultado |
| `POST /api/links`, `GET /api/links/<id>` | links curtos |
| `POST /api/usage`, `DELETE /api/usage` | estatísticas de uso, em lote, e o pedido de apagar |
| `/api/account…` | login com o Google, decks da conta e links que acompanham o deck |

Há limite por IP (cabeçalho `CF-Connecting-IP`), e o log não registra deck nem IP. O Moxfield recusa pedidos de servidor e não é contornado: a tela pede a lista exportada.

A medida de nitidez e o limiar estão explicados em `server/sharpness.cjs`. `node scripts/calibrate-sharpness.mjs` repete a conferência em cartas reais.

### Cartas

A API do Scryfall aceita dois pedidos por segundo nas rotas de coleção, nome e busca, e barra por 30 segundos quem passa disso. Para volume eles pedem que se usem os arquivos diários (bulk data), e é o que o servidor faz: uma vez por dia `server/cards-loader.cjs` baixa o `all_cards` e o `oracle_cards` (uns 230 MB), monta um SQLite novo ao lado e `server/cards.cjs` troca o antigo por ele. O navegador pergunta primeiro a essas rotas. Só o que elas não conhecem, como uma carta anunciada hoje ou um nome com erro de digitação, vai ao Scryfall, no ritmo que eles permitem. As imagens continuam vindo de lá.

A carga roda num processo separado, com pouca memória e prioridade baixa, e o site responde normalmente enquanto isso. Se ela falha, o banco da véspera continua no ar e há nova tentativa em 10 minutos, depois 20, 40, até de 6 em 6 horas. Sem banco nenhum, como na primeira subida, o navegador fala direto com o Scryfall até ele ficar pronto. Um banco estragado é apagado e refeito.

O `cartas.db` ocupa uns 265 MB no volume, e o dobro durante a troca. A carga não começa com menos de 1 GB livre no disco. Ele fica fora da cópia diária, porque se refaz sozinho. `CARTAS=0` no `compose.yml` desliga a carga. No `npm start` ela já vem desligada.

### Contas

O login é opcional: sem ele os decks ficam no navegador, como sempre. Quem entra tem os decks da biblioteca copiados para a conta, e eles aparecem em qualquer aparelho com o mesmo login. As regras estão em `src/account/account-sync.js`. Um deck mudado em dois lugares ao mesmo tempo vira dois decks, e uma edição vale mais do que uma exclusão. O link compartilhado por quem tem conta mostra o deck como ele está na hora.

Do Google o servidor guarda o identificador da conta e o primeiro nome. Ele precisa de `SITE_ORIGIN`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`; os dois últimos ficam em `google.env`, ao lado do `compose.yml` na VPS e fora do git. Sem eles o botão de entrar não aparece. No Google Cloud, o endereço de volta autorizado é `<SITE_ORIGIN>/api/account/callback`.

`infra/backup.sh` leva links, contas e decks todo dia para o Postgres que tem backup fora da máquina, e `copia.sh voltar` os devolve.

### Estatísticas

O que é contado, por quanto tempo fica e o porquê estão em [estatisticas.md](estatisticas.md). Elas ficam num arquivo próprio, `uso.db`, no mesmo volume, que nasce e se limpa sozinho. As somas vão na cópia diária e voltam com `copia.sh voltar`.

## Precons

`npm run update-precons` atualiza o catálogo de produtos físicos do MTGJSON em `data/`: um índice para a busca, um de assinaturas para a identificação automática e um arquivo por precon, baixado só quando é usado. Produtos digitais e conjuntos de terrenos ficam de fora. O workflow `precons.yml` faz isso toda segunda, comita no `main` se algo mudou e chama a publicação.

## Publicação

O site roda num contêiner Node na VPS, atrás do túnel do Cloudflare. Cada push no `main` passa pelos testes, monta a imagem e a guarda no GHCR (`.github/workflows/publicar.yml`). A VPS procura uma imagem nova a cada 2 minutos e troca sozinha. Se a nova não subir, ela volta para a anterior.

O contêiner, o volume, a imagem e a pasta na VPS chamam-se `playtest`, que foi o primeiro endereço do site. Quem abre playtest.carlosandrealmeida.dev é levado ao mesmo lugar em proxy-mat.carlosandrealmeida.dev (`SITE_OLD_HOSTS` no `compose.yml`).

Os arquivos de `infra/` ficam em `/opt/playtest` na VPS e são copiados à mão quando mudam. Os links curtos e as medidas ficam no volume `playtest_dados`. Todo dia às 6h35 UTC o `playtest-copia.timer` leva os links para o banco `playtest`, no Postgres do Skulled, que tem backup fora da máquina. Se o volume se perder, `sudo bash /opt/playtest/copia.sh voltar` devolve os links.
