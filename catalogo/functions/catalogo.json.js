import { montarCatalogo, versaoCatalogo } from './_dados.js';

export async function onRequestGet({ env }) {
  const versao = await versaoCatalogo(env.DB);
  const ler = async col => (await env.DB.prepare('SELECT id, data FROM docs WHERE col = ?').bind(col).all()).results.map(r => ({ ...JSON.parse(r.data), id: r.id }));
  const dados = montarCatalogo(await ler('produtos'), await ler('variacoes'), { whatsapp: env.WHATSAPP || '' });
  return Response.json({ ...dados, versao, atualizadoEm: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
}
