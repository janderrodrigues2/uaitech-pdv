// API do PDV sobre o D1. Tudo, menos o login, exige sessão.
import { configurado, conferirSenha, criarCookie, cookieVazio, usuarioDe } from '../../lib/auth.js';

const COLECOES = new Set(['produtos', 'variacoes', 'entradas', 'vendas', 'caixas', 'recebimentos', 'perdas', 'clientes', 'modelos', 'config']);
const CAMPO = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ID = /^[A-Za-z0-9_-]{1,200}$/;
const OPERADORES = { '==': '=', '>': '>', '>=': '>=', '<': '<', '<=': '<=' };
const MAX_FOTO = 700 * 1024;

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const erro = (status, code, message) => json({ code, message }, status);

class Invalido extends Error {}
const exigir = (cond, msg) => { if (!cond) throw new Invalido(msg); };

const subirVersao = (db, col) => db.prepare('INSERT INTO versoes (col, v) VALUES (?1, 1) ON CONFLICT(col) DO UPDATE SET v = v + 1').bind(col);

async function consultar(db, { col, where = [], orderBy, limit }) {
  exigir(COLECOES.has(col), 'coleção inválida');
  let sql = 'SELECT id, data FROM docs WHERE col = ?';
  const args = [col];
  for (const [campo, op, valor] of where) {
    exigir(CAMPO.test(campo) && Object.hasOwn(OPERADORES, op), 'filtro inválido');
    sql += ` AND json_extract(data, '$.${campo}') ${OPERADORES[op]} ?`;
    args.push(valor);
  }
  if (orderBy) {
    const [campo, dir] = orderBy;
    exigir(CAMPO.test(campo), 'ordem inválida');
    sql += ` ORDER BY json_extract(data, '$.${campo}') ${dir === 'desc' ? 'DESC' : 'ASC'}`;
  }
  if (limit) { sql += ' LIMIT ?'; args.push(Math.max(1, Math.min(10000, limit | 0))); }
  const { results } = await db.prepare(sql).bind(...args).all();
  // "data" já é JSON: montar o texto direto poupa processamento.
  const corpo = '{"docs":[' + results.map(r => `{"id":${JSON.stringify(r.id)},"data":${r.data}}`).join(',') + ']}';
  return new Response(corpo, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function documento(db, metodo, col, id, request) {
  exigir(COLECOES.has(col) && ID.test(id), 'caminho inválido');
  if (metodo === 'GET') {
    const r = await db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?').bind(col, id).first();
    return json({ exists: !!r, data: r ? JSON.parse(r.data) : null });
  }
  if (metodo === 'DELETE') {
    await db.batch([db.prepare('DELETE FROM docs WHERE col = ? AND id = ?').bind(col, id), subirVersao(db, col)]);
    return json({ ok: true });
  }
  const dados = await request.json();
  exigir(dados && typeof dados === 'object' && !Array.isArray(dados), 'dados inválidos');
  if (metodo === 'PUT') {
    await db.batch([
      db.prepare('INSERT INTO docs (col, id, data) VALUES (?, ?, ?) ON CONFLICT(col, id) DO UPDATE SET data = excluded.data').bind(col, id, JSON.stringify(dados)),
      subirVersao(db, col),
    ]);
    return json({ ok: true });
  }
  if (metodo === 'PATCH') {
    const campos = Object.entries(dados).filter(([, v]) => v !== undefined);
    exigir(campos.every(([k]) => CAMPO.test(k)), 'campo inválido');
    if (!campos.length) return json({ ok: true });
    // O D1 limita os argumentos por função SQL, por isso o json_set é aninhado em blocos.
    let expr = 'data';
    const args = [];
    for (let i = 0; i < campos.length; i += 10) {
      const bloco = campos.slice(i, i + 10);
      expr = `json_set(${expr}, ${bloco.map(([k]) => `'$.${k}', json(?)`).join(', ')})`;
      args.push(...bloco.map(([, v]) => JSON.stringify(v)));
    }
    const [r] = await db.batch([db.prepare(`UPDATE docs SET data = ${expr} WHERE col = ? AND id = ?`).bind(...args, col, id), subirVersao(db, col)]);
    return r.meta.changes ? json({ ok: true }) : erro(404, 'not-found', 'Registro não existe mais');
  }
  return erro(405, 'invalid', 'método não aceito');
}

async function login(env, request) {
  if (!configurado(env)) return erro(503, 'sem-senha', 'As senhas ainda não foram configuradas no servidor.');
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const agora = Date.now(), desde = agora - 15 * 60 * 1000;
  const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE ip = ? AND em > ?').bind(ip, desde).first();
  if (t.n >= 10) return erro(429, 'muitas-tentativas', 'Muitas tentativas. Espere 15 minutos.');
  const { usuario, senha } = await request.json();
  if (!(await conferirSenha(env, usuario, senha))) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM tentativas WHERE em <= ?').bind(desde),
      env.DB.prepare('INSERT INTO tentativas (ip, em) VALUES (?, ?)').bind(ip, agora),
    ]);
    return erro(401, 'senha-errada', 'Usuário ou senha incorretos.');
  }
  return json({ usuario }, 200, { 'Set-Cookie': await criarCookie(env, usuario) });
}

export async function onRequest({ request, env, params }) {
  const partes = params.path || [];
  const [rota, a, b] = partes;
  const metodo = request.method;
  try {
    // Pedidos que alteram algo precisam do cabeçalho próprio (outro site não consegue enviá-lo).
    if (metodo !== 'GET' && request.headers.get('X-Uai') !== '1') return erro(403, 'forbidden', 'pedido recusado');
    if (rota === 'login' && metodo === 'POST') return await login(env, request);
    if (rota === 'sair' && metodo === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': cookieVazio });
    const usuario = await usuarioDe(env, request);
    if (!usuario) return erro(401, 'unauthenticated', 'Entre novamente.');
    const db = env.DB;

    if (rota === 'eu') return json({ usuario });
    if (rota === 'versoes') {
      const { results } = await db.prepare('SELECT col, v FROM versoes').all();
      return json(Object.fromEntries(results.map(r => [r.col, r.v])));
    }
    if (rota === 'consulta' && metodo === 'POST') return await consultar(db, await request.json());
    if (rota === 'doc' && partes.length === 3) return await documento(db, metodo, a, b, request);
    if (rota === 'trava' && metodo === 'POST' && partes.length === 3) {
      exigir(COLECOES.has(a) && ID.test(b), 'caminho inválido');
      const { dono, ttlMs } = await request.json();
      const agora = Date.now();
      const r = await db.prepare('INSERT INTO travas (caminho, dono, expira) VALUES (?1, ?2, ?3) ON CONFLICT(caminho) DO UPDATE SET dono = ?2, expira = ?3 WHERE travas.expira < ?4 OR travas.dono = ?2')
        .bind(`${a}/${b}`, String(dono), agora + Math.min(30000, ttlMs | 0), agora).run();
      return r.meta.changes ? json({ ok: true }) : erro(409, 'locked', 'ocupado');
    }
    if (rota === 'trava' && metodo === 'DELETE' && partes.length === 3) {
      const { dono } = await request.json();
      await db.prepare('DELETE FROM travas WHERE caminho = ? AND dono = ?').bind(`${a}/${b}`, String(dono)).run();
      return json({ ok: true });
    }
    if (rota === 'fotos' && metodo === 'POST') {
      const tipo = request.headers.get('Content-Type') || '';
      exigir(['image/jpeg', 'image/png', 'image/webp'].includes(tipo), 'formato de foto não aceito');
      const bytes = new Uint8Array(await request.arrayBuffer());
      exigir(bytes.length > 0 && bytes.length <= MAX_FOTO, 'foto grande demais');
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const id = crypto.randomUUID().replaceAll('-', '');
      await db.prepare('INSERT INTO fotos (id, tipo, dados) VALUES (?, ?, ?)').bind(id, tipo, btoa(bin)).run();
      return json({ id });
    }
    return erro(404, 'not-found', 'rota inexistente');
  } catch (e) {
    if (e instanceof Invalido || e instanceof SyntaxError) return erro(400, 'invalid-argument', e.message);
    console.error(e);
    return erro(500, 'internal', 'Erro no servidor.');
  }
}
