# AGENTS.md

PDV e catálogo da Uai Tech sobre Cloudflare Pages + D1.

**Repositório público.** Nunca commite dados reais, senhas, tokens, telefones, `wrangler.toml` nem exportações do banco.

## Estrutura

- `pdv/`: sistema com login. `public/index.html` é a aplicação; `public/db-cloud.js` implementa a interface `claude.use('db' | 'assets')` que ela usa; `functions/` é a API.
- `catalogo/`: vitrine pública. `functions/_dados.js` define o que pode sair do banco.
- `schema.sql`: tabelas do D1, compartilhado pelos dois projetos.
- `scripts/`: publicação, senhas e importação.

## Regras

- O catálogo nunca mostra quantidade, custo, fornecedor, clientes ou vendas, e só mostra o que tem estoque.
- Capas não se separam por cor; películas sim. Modelos 13, 13 Pro e 13 Pro Max são diferentes.
- Só se vende com o caixa aberto. Editar, cancelar ou devolver venda devolve o estoque.
- Toda rota do PDV, menos o login, exige sessão.
- Toda gravação precisa subir a versão da coleção (tabela `versoes`), senão os outros aparelhos não percebem a mudança.
- Mudanças em campos do banco precisam continuar lendo os registros antigos.

## Limitação conhecida

O estoque é gravado como valor absoluto calculado no aparelho. Duas vendas do mesmo item em aparelhos diferentes, com poucos segundos de diferença, podem perder uma baixa.

## Testar

Copie cada `wrangler.example.toml` para `wrangler.toml`, crie `pdv/.dev.vars` com `SENHA_DONO`, `SENHA_LOJA` e `SESSAO_SEGREDO` (32+ caracteres) e rode `wrangler pages dev --persist-to ../.wrangler-local` em cada pasta, após aplicar `schema.sql` com `wrangler d1 execute uaitech --local`.
