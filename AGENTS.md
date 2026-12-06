# AGENTS.md — uaitech-pdv

PDV, estoque e caixa da Uai Tech (atacado de acessórios para celular), com login. Cloudflare Pages + D1.

**Repositório público.** Nunca commite dados reais, senhas, tokens, telefones, `wrangler.toml` nem exportações do banco.

**Mantenha este arquivo atualizado:** toda mudança de estrutura, regra, publicação ou pendência entra aqui no mesmo commit. Se afetar o catálogo, atualize também o `AGENTS.md` de lá.

## Sistemas

| Repositório | Para quem |
|---|---|
| `uaitech-pdv` (este) | dono e loja (usuários `dono` e `loja`) |
| `uaitech-catalogo` | clientes |

Os dois usam o mesmo banco D1 (`uaitech`). Este grava; o catálogo só lê.

## Estrutura

- `pdv/public/index.html`: a aplicação. `pdv/public/db-cloud.js` implementa a interface `claude.use('db' | 'assets')` que ela usa. A página começa escondida (classe `verificando`) e o `db-cloud.js` a mostra depois de confirmar o login.
- `pdv/functions/`: API e fotos. `pdv/lib/auth.js`: login.
- `schema.sql`: tabelas do D1, usadas também pelo catálogo (`contas` e `sessoes` são só dele; o PDV não as expõe).
- O importador de PDF recorta cada foto em alta resolução (escala 8 sobre a página).
- `scripts/definir-senhas.ps1` (atalho `CRIAR-SENHAS.cmd`): define as senhas e republica.
- `scripts/importar.mjs`: carrega uma exportação no banco. Com `--substituir` **apaga os dados atuais**; só com autorização do dono.
- `scripts/teste.mjs`: teste de ponta a ponta.

## Regras

- Só se vende com o caixa aberto. Venda a prazo exige cliente. Editar, cancelar ou devolver venda devolve o estoque.
- Cliente com dívida não pode ser apagado.
- Capas não se separam por cor; películas sim. Modelos 13, 13 Pro e 13 Pro Max são diferentes.
- Custo unitário = subtotal do item ÷ quantidade, com frete rateado pelo valor; o estoque guarda o custo médio.
- O custo médio é sempre arredondado em 2 casas decimais (o último custo guarda 4).
- Toda rota, menos o login, exige sessão.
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
