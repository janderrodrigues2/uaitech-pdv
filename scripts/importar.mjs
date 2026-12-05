// Carrega uma exportação (um <colecao>.json por coleção, mais fotos/<id>.jpg) no D1 e confere o resultado.
// Uso: node scripts/importar.mjs <pasta-da-exportacao> [--substituir]
// A pasta tem dados reais: deixe-a fora do repositório.
// Precisa de CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const [pasta, opcao] = process.argv.slice(2);
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: conta } = process.env;
if (!pasta || !token || !conta) throw new Error('uso: node scripts/importar.mjs <pasta> [--substituir], com as credenciais no ambiente');
const banco = /database_id\s*=\s*"([^"]+)"/.exec(readFileSync(new URL('../pdv/wrangler.toml', import.meta.url), 'utf8'))[1];

async function sql(texto, params = []) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${conta}/d1/database/${banco}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql: texto, params }),
  });
  const j = await r.json();
  if (!j.success) throw new Error(JSON.stringify(j.errors));
  return j.result[0].results;
}

// O D1 aceita no máximo 100 parâmetros por comando: 33 linhas de 3 colunas.
async function inserir(inicio, fim, linhas) {
  for (let i = 0; i < linhas.length; i += 33) {
    const bloco = linhas.slice(i, i + 33);
    await sql(`${inicio} VALUES ${bloco.map(() => '(?, ?, ?)').join(', ')} ${fim}`, bloco.flat());
  }
}

const docs = [];
for (const arq of readdirSync(pasta).filter(f => f.endsWith('.json'))) {
  const col = arq.slice(0, -5);
  for (const [id, dados] of Object.entries(JSON.parse(readFileSync(join(pasta, arq), 'utf8')))) docs.push([col, id, JSON.stringify(dados)]);
}
const fotos = readdirSync(join(pasta, 'fotos')).filter(f => f.endsWith('.jpg'))
  .map(f => [f.slice(0, -4), 'image/jpeg', readFileSync(join(pasta, 'fotos', f)).toString('base64')]);
if (!docs.length) throw new Error('exportação vazia');

const [{ n }] = await sql('SELECT COUNT(*) AS n FROM docs');
if (n && opcao !== '--substituir') throw new Error(`o banco já tem ${n} registros; para apagar e recarregar, use --substituir`);
if (n) await sql('DELETE FROM docs');

await inserir('INSERT INTO docs (col, id, data)', '', docs);
await inserir('INSERT OR REPLACE INTO fotos (id, tipo, dados)', '', fotos);
for (const col of new Set(docs.map(d => d[0]))) {
  await sql('INSERT INTO versoes (col, v) VALUES (?, 1) ON CONFLICT(col) DO UPDATE SET v = v + 1', [col]);
}

// Confere relendo tudo.
const gravados = new Map((await sql('SELECT col, id, data FROM docs')).map(r => [`${r.col}/${r.id}`, r.data]));
const errados = docs.filter(([c, i, d]) => !gravados.has(`${c}/${i}`) || !isDeepStrictEqual(JSON.parse(gravados.get(`${c}/${i}`)), JSON.parse(d)));
const fotosGravadas = new Map((await sql('SELECT id, dados FROM fotos')).map(r => [r.id, r.dados]));
const fotosErradas = fotos.filter(([id, , d]) => fotosGravadas.get(id) !== d);
for (const r of await sql('SELECT col, COUNT(*) AS n FROM docs GROUP BY col ORDER BY col')) console.log(`${r.col}: ${r.n}`);
console.log(`registros: ${gravados.size} no banco, ${docs.length} na exportação, ${errados.length} diferentes`);
console.log(`fotos: ${fotos.length} enviadas, ${fotosErradas.length} diferentes`);
if (errados.length || fotosErradas.length || gravados.size !== docs.length) process.exit(1);
