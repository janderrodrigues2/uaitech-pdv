// Fotos dos produtos (somente com login).
import { usuarioDe } from '../../lib/auth.js';

export async function onRequestGet({ request, env, params }) {
  if (!(await usuarioDe(env, request))) return new Response('não autorizado', { status: 401 });
  const f = await env.DB.prepare('SELECT tipo, dados FROM fotos WHERE id = ?').bind(params.id).first();
  if (!f) return new Response('não encontrada', { status: 404 });
  const bytes = Uint8Array.from(atob(f.dados), c => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'Content-Type': f.tipo, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
