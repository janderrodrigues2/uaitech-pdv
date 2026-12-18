# AGENTS.md — uaitech-pdv

PDV, estoque e caixa da Uai Tech (atacado de acessórios para celular), com login. Cloudflare Pages + D1.

**Repositório público.** Nunca commite dados reais, senhas, tokens, telefones, `wrangler.toml` nem exportações do banco.

**Mantenha este arquivo atualizado:** toda mudança de estrutura, regra, publicação ou pendência entra aqui no mesmo commit. Se afetar o catálogo, atualize também o `AGENTS.md` de lá.

## Sistemas

| Repositório | Para quem |
|---|---|
| `uaitech-pdv` (este) | dono, loja (usuários `dono` e `loja`) e funcionários (cadastrados pelo dono) |
| `uaitech-catalogo` | clientes |

Os dois usam o mesmo banco D1 (`uaitech`). Este grava; o catálogo só lê.

## Estrutura

- `pdv/public/index.html`: a aplicação. `pdv/public/db-cloud.js` implementa a interface `claude.use('db' | 'assets')` que ela usa. A página começa escondida (classe `verificando`) e o `db-cloud.js` a mostra depois de confirmar o login.
- `pdv/functions/`: API e fotos. `pdv/lib/auth.js`: login (`dono` e `loja` com senha em secret; funcionários na tabela `funcionarios`, senha PBKDF2; papel `dono`, `loja` ou `funcionario`).
- Relatório tem três abas: Período (vendas de um intervalo de datas), Histórico (todas as vendas, da mais nova para a mais antiga, 50 por vez com "Carregar mais", e busca por nº ou cliente) e A receber (fiados por cliente, com o relatório de fiados: imprimir/PDF em duas opções: simplificado (só nome e valor de cada cliente) ou completo (resumo por cliente e depois as vendas em aberto de cada um), copiar texto para WhatsApp (cliente, total e, embaixo, data e valor de cada pendência) e baixar planilha CSV).
- Telas só do dono (menu Administração): Funcionários (cadastrar, trocar senha, desativar) e Histórico de alterações.
- `schema.sql`: tabelas do D1, usadas também pelo catálogo (`contas` e `sessoes` são só dele; o PDV não as expõe). `funcionarios` e `historico` são só do PDV. Ao publicar uma mudança de tabela, aplique o schema no banco publicado antes do deploy (`wrangler d1 execute uaitech --remote --file schema.sql`).
- Cada tela tem seu link no endereço (`#vender`, `#relatorio`, `#vendas`, `#pendencias`, `#clientes`...): recarregar mantém a tela e o voltar do navegador volta para a tela anterior. Tela nova entra na lista `VIEWS`.
- Desempenho: o leitor de PDF (pdf.js, cdnjs) só é baixado quando alguém importa um pedido; o `db-cloud.js` busca juntas as coleções que mudaram; as atualizações do banco redesenham a tela no máximo uma vez por quadro (`renderLogo`).
- O importador de PDF recorta cada foto em alta resolução (escala 8 sobre a página).
- `scripts/definir-senhas.ps1` (atalho `CRIAR-SENHAS.cmd`): define as senhas e republica.
- `scripts/importar.mjs`: carrega uma exportação no banco. Com `--substituir` **apaga os dados atuais**; só com autorização do dono.
- `scripts/teste.mjs`: teste de ponta a ponta.

## Regras

- Só se vende com o caixa aberto. Venda a prazo exige cliente. Editar, cancelar ou devolver venda devolve o estoque.
- Pagamento na venda: uma caixa com Dinheiro, Pix, Cartão de débito, Cartão de crédito ou A prazo (sem escolha não finaliza). "Dividir em duas formas": digita-se o valor da 1ª e o resto vai para a 2ª (que pode ser A prazo). Isso vira o mesmo `pagamentos` de sempre (`ajustarPags`); vendas antigas com 3+ formas abrem na lista livre antiga. Recebimentos de fiado feitos depois (`pendencia`) aparecem só para leitura ao editar.
- Na tela de vender, a explicação da busca fica no botão "?" ao lado dela.
- Campo de número só aceita número: `h()` troca `type:number` por texto com `inputmode=numeric` (só dígitos); `class="money"` ou `inputmode=decimal` aceita dígitos, ponto e uma vírgula; `type=tel` aceita dígitos, espaço, `()+-`. O filtro é global (`TIPO_CAMPO`/`LIMPA_CAMPO`), então campo novo só precisa usar esses atributos.
- Enquanto o banco conecta, as telas mostram "Carregando…".
- Pedido em PDF para o cliente: botão "PDF" nas listas de vendas (`abrirPdfVenda`/`pdfVenda`, jsPDF do cdnjs, baixado quando a lista aparece). Leva só preço de venda, pagamentos, a prazo e devoluções; **nunca** custo nem lucro. Abre o PDF numa aba nova para ver (dali dá para salvar ou compartilhar); se o navegador bloquear a aba, baixa o arquivo.
- Cliente com dívida não pode ser apagado.
- Capas não se separam por cor; películas sim. Modelos 13, 13 Pro e 13 Pro Max são diferentes.
- Custo unitário = subtotal do item ÷ quantidade, com frete rateado pelo valor; o estoque guarda o custo médio.
- O custo médio é sempre arredondado em 2 casas decimais (o último custo guarda 4).
- Toda rota, menos o login, exige sessão. `/api/funcionarios` e `/api/historico` são só do dono.
- Vendas, caixas e recebimentos têm histórico: toda criação, alteração e exclusão feita por `/api/doc` grava em `historico` (quem, quando, antes e depois) no mesmo lote da gravação. É no servidor, então vale para qualquer tela. Não grave essas coleções por outro caminho.
- Funcionário desativado ou com senha trocada perde a sessão na hora. Funcionários nunca são apagados (o histórico aponta para eles). Usuários `dono` e `loja` são reservados.
- Toda gravação precisa subir a versão da coleção (tabela `versoes`), senão os outros aparelhos e o catálogo não percebem.
- Mudanças em campos do banco precisam continuar lendo os registros antigos.

## Publicar

Um commit não publica nada. Dentro de `pdv/`:

```
npx wrangler@4 pages deploy --branch main
```

Precisa de `pdv/wrangler.toml` (copie de `wrangler.example.toml` e coloque o `database_id` real) e das variáveis `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.

## Testar

1. Crie `pdv/.dev.vars` com `SENHA_DONO`, `SENHA_LOJA` e `SESSAO_SEGREDO` (32+ caracteres).
2. Escolha uma pasta local para o banco de teste e aplique `schema.sql` nela com `wrangler d1 execute uaitech --local --persist-to <pasta>`.
3. Rode `wrangler pages dev --persist-to <pasta>` em `pdv/` (porta 8788) e em `catalogo/` do repositório do catálogo (porta 8789).
4. `TESTE_SENHA=<senha da loja> node scripts/teste.mjs`.

Para usar no computador sem login, acrescente `SEM_SENHA=1` ao `pdv/.dev.vars`. Só vale em `localhost`/`127.0.0.1`; nunca crie essa variável no Cloudflare. Retire-a antes de rodar `scripts/teste.mjs`, que confere o bloqueio sem login.

Teste sempre com dados fictícios.

## Dados

O banco tem os dados reais, copiados do sistema antigo (claude.ai) em dezembro de 2026. O sistema antigo não recebe mais lançamentos.

## Limitação conhecida

O estoque é gravado como valor absoluto calculado no aparelho. Duas vendas do mesmo item em aparelhos diferentes, com poucos segundos de diferença, podem perder uma baixa.
