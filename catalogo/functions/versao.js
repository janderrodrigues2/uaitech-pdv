import { versaoCatalogo } from './_dados.js';

export async function onRequestGet({ env }) {
  return Response.json({ versao: await versaoCatalogo(env.DB) }, { headers: { 'Cache-Control': 'no-store' } });
}
