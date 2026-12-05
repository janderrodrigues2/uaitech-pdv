// Teste de ponta a ponta com dados fictícios, contra os servidores locais.
// Carrega o db-cloud.js de verdade, simulando só o mínimo do navegador.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const PDV = 'http://127.0.0.1:8788', CAT = 'http://127.0.0.1:8789';
const SENHA = process.env.TESTE_SENHA;
let cookie = '';
const fetchOriginal = fetch;
const comCookie = async (url, opt = {}) => {
  const r = await fetchOriginal(PDV + url, { ...opt, headers: { ...opt.headers, ...(cookie ? { Cookie: cookie } : {}) } });
  const novo = r.headers.get('set-cookie');
  if (novo) cookie = novo.split(';')[0];
  return r;
};
const H = { 'X-Uai': '1', 'Content-Type': 'application/json' };

// sem login
assert.equal((await comCookie('/api/versoes')).status, 401, 'API aberta sem login');
assert.equal((await comCookie('/_blob/x')).status, 401, 'foto aberta sem login');
assert.equal((await comCookie('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
assert.equal((await comCookie('/api/login', { method: 'POST', headers: H, body: JSON.stringify({ usuario: 'loja', senha: 'errada' }) })).status, 401);
assert.equal((await comCookie('/api/login', { method: 'POST', headers: H, body: JSON.stringify({ usuario: 'loja', senha: SENHA }) })).status, 200);

const window = {}, document = { hidden: false, addEventListener() {}, getElementById: () => null };
new Function('window', 'document', 'fetch', 'setInterval', readFileSync(new URL('../pdv/public/db-cloud.js', import.meta.url), 'utf8'))(window, document, comCookie, () => 0);
const db = await window.claude.use('db');

const prod = db.collection('produtos').doc();
await prod.set({ nome: 'Pelicula 3D fina teste', tipo: 'Película', marca: 'iPhone', fornecedor: 'SEGREDO', precoVenda: 2.5, fotoId: null });
const vari = db.collection('variacoes').doc();
await vari.set({ produtoId: prod.id, modelo: '13 PRO', cor: 'Preta', estoque: 3, custoMedio: 9.87, precoVenda: null });

let snap = await new Promise(ok => db.collection('variacoes').onSnapshot(ok));
assert.ok(snap.docs.some(d => d.id === vari.id && d.data().estoque === 3));

const foto = await (await comCookie('/api/fotos', { method: 'POST', headers: { 'X-Uai': '1', 'Content-Type': 'image/jpeg' }, body: readFileSync(new URL('../pdv/public/fotos/ex-1.jpg', import.meta.url)) })).json();
await db.doc('produtos/' + prod.id).update({ fotoId: foto.id });

let cat = await (await fetchOriginal(CAT + '/catalogo.json')).json();
let p = cat.produtos.find(x => x.id === prod.id);
assert.equal(p.modelos[0].m, '13 PRO Preta');
assert.equal(p.nome, 'Película 3D fina teste');
assert.ok(!/SEGREDO|custo|9\.87|estoque|fornecedor/i.test(JSON.stringify(cat)), 'catálogo vazou dado interno');
assert.equal((await fetchOriginal(CAT + '/' + p.foto)).status, 200);
const antes = (await (await fetchOriginal(CAT + '/versao')).json()).versao;

await db.doc('variacoes/' + vari.id).update({ estoque: 0 });
assert.ok((await (await fetchOriginal(CAT + '/versao')).json()).versao > antes);
cat = await (await fetchOriginal(CAT + '/catalogo.json')).json();
assert.ok(!cat.produtos.some(x => x.id === prod.id), 'produto sem estoque continua no catálogo');

// consultas usadas pelo PDV
const venda = db.collection('vendas').doc();
const campos = Object.fromEntries('a b c d e f g h i j k l m n'.split(' ').map(k => [k, 1]));
await venda.set({ criadoEm: '2026-01-02', pendente: 5, clienteId: 'c1' });
await venda.update({ ...campos, pagamentos: [{ valor: 1 }], clienteId: null, clienteNome: 'x', pendente: 4 });
const lida = (await venda.get()).data();
assert.deepEqual([lida.n, lida.pagamentos[0].valor, lida.clienteId, lida.pendente], [1, 1, null, 4]);
assert.ok((await db.collection('vendas').where('pendente', '>', 0.009).get()).size >= 1);
assert.ok((await db.collection('vendas').where('criadoEm', '>=', '2026-01-01').where('criadoEm', '<', '2026-02-01').limit(10).get()).size >= 1);
assert.ok((await db.collection('vendas').orderBy('criadoEm', 'desc').limit(1).get()).size === 1);

const cont = db.doc('config/contador');
await cont.acquire({ holder: 'a', ttlMs: 2000 });
await cont.acquire({ holder: 'b', ttlMs: 2000 }); // espera a trava anterior vencer

await venda.delete(); await vari.delete(); await prod.delete();
assert.equal((await venda.get()).exists, false);
console.log('TODOS OS TESTES PASSARAM');
process.exit(0);
