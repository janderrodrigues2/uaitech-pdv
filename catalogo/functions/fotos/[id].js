// Só entrega fotos que estão em uso por algum produto.
export async function onRequestGet({ env, params }) {
  const f = await env.DB.prepare(
    "SELECT tipo, dados FROM fotos WHERE id = ?1 AND EXISTS (SELECT 1 FROM docs WHERE col = 'produtos' AND json_extract(data, '$.fotoId') = ?1)"
  ).bind(params.id).first();
  if (!f) return new Response('não encontrada', { status: 404 });
  const bytes = Uint8Array.from(atob(f.dados), c => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'Content-Type': f.tipo, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}
