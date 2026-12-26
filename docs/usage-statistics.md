# Estatísticas de uso

O site conta como é usado para o dono saber o que melhorar e para uma futura página de números, com precons, comandantes e cartas mais impressos. A coleta é nossa, sem Google Analytics nem outro terceiro. Esta página diz o que entra, o que ficou de fora e em que fontes a divisão se apoia.

O código está em `src/usage/privacy.js` (a escolha e o aviso), `src/usage/usage.js` (o envio), `src/usage/usage-app.js` (o que o app conta), `server/usage.cjs` (a lista fechada, o banco e a limpeza) e `server/usage-queries.cjs` (as perguntas prontas).

## Quem entra em quê

| Situação | O navegador guarda | O navegador manda | O servidor guarda |
|---|---|---|---|
| Não respondeu ao aviso | nada | o que a pessoa fez, sem identificador | só somas |
| Recusou | a palavra "no" | nada | a chegada à página, somada. O que estava ligado ao número é apagado |
| Aceitou | um número aleatório de 128 bits, trocado a cada 180 dias, e o da visita, que acaba depois de 30 minutos parada | o que fez, o ambiente e a velocidade, com o número | somas, e os passos da visita por 90 dias |
| Sec-GPC ou Do Not Track | nada | nada | nada |

O aviso não aparece sozinho na mesa nem para quem usa GPC ou Do Not Track. A escolha muda em Cookies, no rodapé das páginas ou no menu de três pontos.

As cartas de um PDF vão num envio só delas, que o servidor recusa se vier com identificador. O feitio do deck (cores, tipos, custo médio) também nunca fica ao lado do número, mesmo com aceite.

## O que é coletado

As somas ficam para sempre na tabela `contagens`, uma linha por dia, nome e chave. O nome entre crases é o que se passa para `contar()` e `serie()`.

### Na chegada, contado pelo servidor

Usa só o que já vem no pedido da página. Cada dado soma sozinho, então não dá para cruzar o país com o navegador. Robôs, recarga, prefetch e navegação interna não contam.

| Dado | Para que pergunta |
|---|---|
| `entrada.pagina` | Por onde as pessoas chegam? |
| `entrada.origem`, só o domínio | Que sites trazem gente? |
| `entrada.pais`, do cabeçalho do Cloudflare | De que países elas são? |
| `entrada.lingua`, sem a região | Que tradução falta? |
| `entrada.navegador`, `entrada.sistema`, `entrada.aparelho`, só a família | Onde o site precisa ser testado? |

### Do que a pessoa faz

| Dado | Para que pergunta |
|---|---|
| `pagina.vista`, `pagina.idioma` | Quais precons e páginas são mais vistos, e em que idioma? |
| `importar.origem` e `importar.falha`, com o motivo | De onde vêm os decks e que origem anda quebrada? |
| `importar.precon`, `importar.tamanho` | Que precons interessam e de que tamanho são os decks? |
| `busca.vazia` | Quantas buscas de precon não acham nada? O texto não é guardado |
| `pdf.total` (baixou, prévia, só o que mudou) | Quantos PDFs o site faz? |
| `pdf.papel`, `pdf.tamanho`, `pdf.linhas`, `pdf.fichas`, `pdf.terrenos`, `pdf.dupla` | Que opções valem ser o padrão? |
| `pdf.folhas`, `pdf.decks`, `pdf.cartas`, `pdf.nitidas` | Quanto se imprime de cada vez, e quantas cartas ganham imagem melhor? |
| `pdf.demorou`, `pdf.desde`, `pdf.parou` | Quanto a pessoa espera, quanto tempo leva até o primeiro PDF e em que passo ela desiste? |
| `pdf.pais`, `pdf.aparelho`, `pdf.hora` (UTC) | Quem imprime é diferente de quem só visita? |
| `imprimir.precon` | Quais são os precons mais impressos? O tema sai daqui, junto com o catálogo |
| `imprimir.origem`, `imprimir.tamanho`, `imprimir.cores`, `imprimir.custo`, `imprimir.tipo`, `imprimir.comandante` | Como são os decks impressos? |
| `ferramenta` | Quem usa troca de edição, histórico, compartilhar, conta e o resto? Cada uma conta uma vez por página aberta |
| `erro`, só o tipo do JavaScript | Alguma versão quebrou? |
| `aviso` | Quantas pessoas aceitaram? |

### Cartas

A tabela `cartas` soma por mês, e não por dia, em quantos decks e com quantas cópias cada carta saiu, em que edição e se era comandante. Cada deck conta uma vez enquanto a página está aberta. O nome só entra se estiver no catálogo do Scryfall, que o servidor baixa toda semana. Cartas avulsas, fichas e o PDF só com o que mudou não entram.

Depois de 12 meses, a carta que só um deck imprimiu naquele mês sai. Isso acontece antes se o arquivo passar de 70% do tamanho máximo. As consultas só mostram carta com três decks ou mais, porque num mês parado a tabela crua ainda pode lembrar uma lista. Por isso a página futura deve passar sempre por `server/usage-queries.cjs`.

### Só de quem aceitou

| Dado | Prazo | Para que pergunta |
|---|---|---|
| Os passos da visita, com hora e número aleatório (`eventos`) | 90 dias | Em que ordem as pessoas usam o site? |
| `visita.largura` em faixas, `visita.tema`, `visita.tocavel` | soma para sempre | Que telas importam? |
| `campanha.origem`, `campanha.meio`, `campanha.nome` (utm) | soma para sempre | Uma divulgação funcionou? |
| `vital.lcp`, `vital.inp`, `vital.cls` | soma para sempre | O site é rápido no aparelho das pessoas? |
| `visitante`, `visitante.volta`, `visitante.ativos` | soma para sempre | Quanta gente volta, e depois de quantos dias? |
| `visita.passo`, `visita.chegou`, `visita.paginas`, `visita.minutos` | soma para sempre | Quantas visitas chegam ao PDF? |

As somas das duas últimas linhas são feitas quando o dia fecha, antes de os passos serem apagados. Elas valem só para quem aceitou e não devem ser apresentadas como o total de visitantes.

## O que decidimos não coletar

| Dado | Motivo |
|---|---|
| IP e User-Agent inteiro | Identificam. O IP fica só na memória, para o limite de pedidos |
| E-mail, nome e id da conta | A estatística não precisa saber quem é |
| Texto digitado, lista colada, título e endereço de deck | Podem dizer quem é a pessoa ou qual é o deck |
| Ligação entre cartas e o número de quem aceitou | O gosto de alguém não é estatística |
| Visitantes únicos de quem não aceitou | Plausible e Umami fazem isso com um código tirado do IP e do User-Agent. Pelas diretrizes do EDPB, isso ainda pode depender de consentimento, e aqui a conta não vale o risco |
| Quantas pessoas recusaram | Depois do não, nada é enviado |
| Cidade, região e versão do navegador | Deixam grupos pequenos demais e não mudam nenhuma decisão |
| Tema de deck particular | Teria de ser adivinhado pelas cartas |
| Gravação de tela, cliques e rolagem | Muito dado sobre a pessoa para pouca resposta |

## O banco

As estatísticas ficam em `/dados/uso.db`, separado das contas. Se ele encher ou estragar, o site segue sem contar e os decks nem percebem. O teto é de 256 MB.

A manutenção roda sozinha de hora em hora. Ela fecha os dias que passaram, apaga passos com mais de 90 dias e tira a cauda das cartas.

Numa simulação de um ano com 200 visitas e 40 PDFs de 75 cartas por dia, o arquivo ficou com 33 MB, dos quais 22 são de cartas. Com 2.000 visitas por dia durante 60 dias, ficou com 59 MB. A simulação sorteia cartas e edições mais espalhadas do que as reais, então o esperado é menos.

Contra lixo, cada evento tem nome e valores numa lista fechada, e um campo a mais derruba o evento. Um pedido leva no máximo 64 KB. Há limite por endereço a cada 10 minutos e outro para o site inteiro por dia. Domínios e campanhas, que não têm lista, param em 200 valores diferentes por dia.

A cópia diária leva `contagens` e `cartas` para o Postgres (`uso_contagens` e `uso_cartas`) e só escreve as linhas que mudaram. Os passos de quem aceitou não vão, para o prazo de 90 dias e o pedido de apagar valerem de verdade.

## As perguntas prontas

```js
const { createConsultas } = require("./server/consultas.cjs");
const C = createConsultas(uso.db, { precons }); // .precons.json do build
C.preconsMaisImpressos({ dias: 30, limite: 20 });
C.comandantesMaisImpressos({ dias: 90 });
C.importacoes({ dias: 7 });
```

Também há `preconsMaisImportados`, `preconsMaisVistos`, `temas`, `cartasMaisImpressas`, `colecoesMaisImpressas`, `edicoesDaCarta`, `cores`, `tipos`, `velocidade` e as gerais `contar`, `serie`, `total` e `media`. Nenhuma tem rota pública ainda.

## Fontes

Lidas em 26 de dezembro de 2026. Isto é a leitura de quem fez o código, não um parecer jurídico.

- [LGPD, Lei 13.709](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm). O artigo 12 deixa de fora o dado anonimizado, o 7º e o 10 tratam do legítimo interesse, e o 8º manda que voltar atrás seja fácil.
- [Guia de cookies da ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf). A medição de audiência pode se apoiar no legítimo interesse quando é agregada e não forma perfil. O aviso precisa de recusar à vista, sem destacar só o aceitar.
- CNIL, [medição de audiência](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies-solutions-pour-les-outils-de-mesure-daudience), [linhas diretrizes](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/lignes-directrices-modificatives-et-recommandation) e [ficha 16](https://www.cnil.fr/en/sheet-ndeg16-use-analytics-your-websites-and-applications). A isenção pede estatística anônima, só do próprio site, sem campanha, só com o domínio de origem e com a oposição respeitada. É daí que vem o silêncio completo do navegador depois do não, e a utm só com aceite.
- [Diretrizes 2/2023 do EDPB](https://www.edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf). Um script que manda dados lidos do aparelho já é acesso, mesmo sem cookie. Por isso, antes do aceite, o navegador não lê largura, tema nem velocidade, e o país e a família do navegador saem do cabeçalho. Por essa leitura rígida, até o envio das ações sem identificador pode ser discutido na Europa.
- [Plausible](https://plausible.io/data-policy), [Umami](https://umami.is/docs/faq) com o [código da sessão](https://raw.githubusercontent.com/umami-software/umami/master/src/lib/crypto.ts), e GoatCounter sobre [sessões](https://www.goatcounter.com/help/sessions) e [GDPR](https://www.goatcounter.com/help/gdpr). Os três contam visitas sem cookie. O GoatCounter guarda só somas que não se cruzam, e a chegada daqui segue essa ideia.
- [Global Privacy Control](https://w3c.github.io/gpc/), cabeçalhos do [Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/) e os [cookies dele](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/), [sendBeacon](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/sendBeacon) e [Web Vitals](https://web.dev/articles/vitals).
- [EDHREC](https://edhrec.com/), [MTGTop8](https://www.mtgtop8.com/topcards) e [Archidekt](https://archidekt.com/) publicam comandantes e cartas mais usados por período, temas, cores e arquétipos. As consultas prontas seguem essa linha.

O ICO e a lei britânica recusaram a leitura automática e não foram lidos.
