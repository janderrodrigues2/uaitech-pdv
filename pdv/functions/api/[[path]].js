// API do PDV sobre o D1. Tudo, menos o login, exige sessão.
import { configurado, conferirSenha, criarCookie, cookieVazio, usuarioDe, novaSenha, RESERVADOS, USUARIO_VALIDO } from '../../lib/auth.js';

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

// Vendas, caixas e recebimentos têm histórico: quem mexeu, quando, e o que mudou (antes e depois).
const COM_HISTORICO = new Set(['vendas', 'caixas', 'recebimentos']);
const dataBr = iso => iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
function referencia(col, d) {
  if (!d) return '';
  if (col === 'vendas') return d.numero ? `Venda nº ${d.numero}` : 'Venda';
  if (col === 'caixas') return `Caixa aberto em ${dataBr(d.abertoEm)}`;
  return `Recebimento${d.numero ? ' da venda nº ' + d.numero : ''}`;
}
function diferencas(antes, depois) {
  const a = {}, b = {};
  for (const k of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
    if (JSON.stringify(antes[k]) !== JSON.stringify(depois[k])) { a[k] = antes[k] ?? null; b[k] = depois[k] ?? null; }
  }
  return [a, b, Object.keys(a).length > 0];
}
const registro = (db, u, col, id, acao, ref, antes, depois) => db.prepare('INSERT INTO historico (em, usuario, nome, col, doc, acao, ref, antes, depois) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(new Date().toISOString(), u.usuario, u.nome, col, id, acao, ref, antes == null ? null : JSON.stringify(antes), depois == null ? null : JSON.stringify(depois));

async function documento(db, metodo, col, id, request, u) {
  exigir(COLECOES.has(col) && ID.test(id), 'caminho inválido');
  if (metodo === 'GET') {
    const r = await db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?').bind(col, id).first();
    return json({ exists: !!r, data: r ? JSON.parse(r.data) : null });
  }
  const logar = COM_HISTORICO.has(col);
  const anterior = logar ? await db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?').bind(col, id).first().then(r => r ? JSON.parse(r.data) : null) : null;
  if (metodo === 'DELETE') {
    const lote = [db.prepare('DELETE FROM docs WHERE col = ? AND id = ?').bind(col, id), subirVersao(db, col)];
    if (logar && anterior) lote.push(registro(db, u, col, id, 'apagou', referencia(col, anterior), anterior, null));
    await db.batch(lote);
    return json({ ok: true });
  }
  const dados = await request.json();
  exigir(dados && typeof dados === 'object' && !Array.isArray(dados), 'dados inválidos');
  if (metodo === 'PUT') {
    const lote = [
      db.prepare('INSERT INTO docs (col, id, data) VALUES (?, ?, ?) ON CONFLICT(col, id) DO UPDATE SET data = excluded.data').bind(col, id, JSON.stringify(dados)),
      subirVersao(db, col),
    ];
    if (logar) {
      if (!anterior) lote.push(registro(db, u, col, id, 'criou', referencia(col, dados), null, dados));
      else { const [a, b, mudou] = diferencas(anterior, dados); if (mudou) lote.push(registro(db, u, col, id, 'alterou', referencia(col, dados), a, b)); }
    }
    await db.batch(lote);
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
    const lote = [db.prepare(`UPDATE docs SET data = ${expr} WHERE col = ? AND id = ?`).bind(...args, col, id), subirVersao(db, col)];
    if (logar && anterior) {
      const pedaco = Object.fromEntries(campos.map(([k]) => [k, anterior[k]]));
      const [a, b, mudou] = diferencas(pedaco, Object.fromEntries(campos));
      if (mudou) lote.push(registro(db, u, col, id, 'alterou', referencia(col, { ...anterior, ...Object.fromEntries(campos) }), a, b));
    }
    const [r] = await db.batch(lote);
    return r.meta.changes ? json({ ok: true }) : erro(404, 'not-found', 'Registro não existe mais');
  }
  return erro(405, 'invalid', 'método não aceito');
}

// Só o dono: cadastro de funcionários e consulta do histórico.
async function administracao(db, rota, a, metodo, request, url) {
  if (rota === 'historico' && metodo === 'GET') {
    const col = url.searchParams.get('col'), doc = url.searchParams.get('doc'), antes = Number(url.searchParams.get('antes')) || 0;
    const limite = Math.max(1, Math.min(200, Number(url.searchParams.get('limite')) || 100));
    let sql = 'SELECT id, em, usuario, nome, col, doc, acao, ref, antes, depois FROM historico WHERE 1=1';
    const args = [];
    if (col) { exigir(COM_HISTORICO.has(col), 'coleção inválida'); sql += ' AND col = ?'; args.push(col); }
    if (doc) { exigir(ID.test(doc), 'documento inválido'); sql += ' AND doc = ?'; args.push(doc); }
    if (antes) { sql += ' AND id < ?'; args.push(antes); }
    const { results } = await db.prepare(sql + ' ORDER BY id DESC LIMIT ?').bind(...args, limite).all();
    return json({ itens: results.map(r => ({ ...r, antes: r.antes ? JSON.parse(r.antes) : null, depois: r.depois ? JSON.parse(r.depois) : null })) });
  }
  if (rota === 'funcionarios') {
    if (metodo === 'GET') {
      const { results } = await db.prepare('SELECT usuario, nome, ativo, criado FROM funcionarios ORDER BY nome').all();
      return json({ itens: results });
    }
    const d = await request.json();
    if (metodo === 'POST') {
      const usuario = String(d.usuario || '').trim().toLowerCase(), nome = String(d.nome || '').trim();
      exigir(USUARIO_VALIDO.test(usuario) && !RESERVADOS.includes(usuario), 'Usuário: 3 a 20 letras minúsculas, números ou _.');
      exigir(nome && nome.length <= 60, 'Informe o nome.');
      exigir(String(d.senha || '').length >= 6, 'A senha precisa ter pelo menos 6 caracteres.');
      const { sal, senha } = await novaSenha(d.senha);
      const r = await db.prepare('INSERT INTO funcionarios (usuario, nome, sal, senha, ativo, criado) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(usuario) DO NOTHING').bind(usuario, nome, sal, senha, new Date().toISOString()).run();
      return r.meta.changes ? json({ ok: true }) : erro(409, 'ja-existe', 'Esse usuário já existe.');
    }
    if (metodo === 'PATCH' && a) {
      exigir(USUARIO_VALIDO.test(a), 'usuário inválido');
      const sets = [], args = [];
      if (d.nome !== undefined) { exigir(String(d.nome).trim() && String(d.nome).length <= 60, 'Informe o nome.'); sets.push('nome = ?'); args.push(String(d.nome).trim()); }
      if (d.ativo !== undefined) { sets.push('ativo = ?'); args.push(d.ativo ? 1 : 0); }
      if (d.senha !== undefined) { exigir(String(d.senha).length >= 6, 'A senha precisa ter pelo menos 6 caracteres.'); const n = await novaSenha(d.senha); sets.push('sal = ?', 'senha = ?'); args.push(n.sal, n.senha); }
      if (!sets.length) return json({ ok: true });
      const r = await db.prepare(`UPDATE funcionarios SET ${sets.join(', ')} WHERE usuario = ?`).bind(...args, a).run();
      return r.meta.changes ? json({ ok: true }) : erro(404, 'not-found', 'Funcionário não existe.');
    }
  }
  return erro(404, 'not-found', 'rota inexistente');
}
async function login(env, request) {
  if (!configurado(env)) return erro(503, 'sem-senha', 'As senhas ainda não foram configuradas no servidor.');
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const agora = Date.now(), desde = agora - 15 * 60 * 1000;
  const t = await env.DB.prepare('SELECT COUNT(*) AS n FROM tentativas WHERE ip = ? AND em > ?').bind(ip, desde).first();
  if (t.n >= 10) return erro(429, 'muitas-tentativas', 'Muitas tentativas. Espere 15 minutos.');
  const { usuario, senha } = await request.json();
  const quem = await conferirSenha(env, usuario, senha);
  if (!quem) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM tentativas WHERE em <= ?').bind(desde),
      env.DB.prepare('INSERT INTO tentativas (ip, em) VALUES (?, ?)').bind(ip, agora),
    ]);
    return erro(401, 'senha-errada', 'Usuário ou senha incorretos.');
  }
  return json(quem, 200, { 'Set-Cookie': await criarCookie(env, quem.usuario) });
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

    if (rota === 'eu') return json(usuario);
    if (rota === 'historico' || rota === 'funcionarios') {
      if (usuario.papel !== 'dono') return erro(403, 'forbidden', 'Só o dono pode ver isto.');
      return await administracao(db, rota, a, metodo, request, new URL(request.url));
    }
    if (rota === 'versoes') {
      const { results } = await db.prepare('SELECT col, v FROM versoes').all();
      return json(Object.fromEntries(results.map(r => [r.col, r.v])));
    }
    if (rota === 'consulta' && metodo === 'POST') return await consultar(db, await request.json());
    if (rota === 'doc' && partes.length === 3) return await documento(db, metodo, a, b, request, usuario);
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
