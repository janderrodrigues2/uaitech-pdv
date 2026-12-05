// Monta o catálogo a partir do banco. Só sai o que o cliente pode ver:
// nome limpo, tipo, preço de venda, foto e os modelos disponíveis.
// Nunca custo, quantidade, fornecedor, clientes ou vendas.

const palavra = (p, flags = 'gu') => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${p})(?![\\p{L}\\p{N}_])`, flags);
const TROCAS = [
  ['Pelicula', 'Película'], ['Acrírico', 'Acrílico'], ['Camera', 'Câmera'], ['Typec', 'Type-C'], ['Tipo-C', 'Type-C'],
  ['4\\.1a', '4.1A'], ['17pro', '17 Pro'], ['Pd(\\d+)w', 'PD $1W'], ['Pd', 'PD'], ['(\\d+)w', '$1W'], ['Usb', 'USB'],
  ['2usb', '2 USB'], ['Ios', ''], ['E', 'e'], ['De', 'de'], ['Da', 'da'], ['Com', 'com'], ['Para', 'para'], ['Em', 'em'],
].map(([de, para]) => [palavra(de), para]);

export function limparNome(nome) {
  let n = String(nome || '').trim().replace(/^\d+-/, '');
  n = n.replace(/\s*-?\s*A?'?gold(?![\p{L}\p{N}_]).*$/iu, '');   // código do fornecedor
  n = n.replace(/\s+C[AB]\d+(-\d+)?$/i, '');
  n = n.replace(/(?<=\w)-(?=[A-Za-z]{2,})/g, ' - ');
  for (const [de, para] of TROCAS) n = n.replace(de, para);
  n = n.replace(/\s+/g, ' ').replace(/^[ -]+|[ -]+$/g, '');
  return n ? n[0].toUpperCase() + n.slice(1) : n;
}

function marcaDoModelo(m, padrao) {
  const u = m.toUpperCase();
  if (u.startsWith('IPHONE')) return 'iPhone';
  if (/^(SAMSUNG|GALAXY)/.test(u)) return 'Samsung';
  if (/^(MOTO|MOTOROLA)/.test(u)) return 'Motorola';
  if (/^(REDMI|POCO|XIAOMI|MI )/.test(u)) return 'Xiaomi';
  if (u.startsWith('REALME')) return 'Realme';
  return padrao || '';
}

const ORDEM = { Capa: 0, 'Película': 1, Carregador: 2, Cabo: 3 };
const natural = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function montarCatalogo(produtos, variacoes, { loja = 'Uai Tech', whatsapp = '', mostrarPreco = true } = {}) {
  const porProduto = new Map();
  for (const v of variacoes) {
    if (!porProduto.has(v.produtoId)) porProduto.set(v.produtoId, []);
    porProduto.get(v.produtoId).push(v);
  }
  const saida = [];
  for (const p of produtos) {
    const modelos = new Map();
    for (const v of porProduto.get(p.id) || []) {
      if (!((v.estoque || 0) > 0)) continue; // modelo sem estoque não aparece
      let nome = (v.modelo || '').trim() || 'Único';
      if (v.cor && !nome.toLowerCase().includes(v.cor.toLowerCase())) nome += ' ' + v.cor;
      const chave = nome.toLowerCase();
      if (modelos.has(chave)) continue;
      const preco = v.precoVenda ?? p.precoVenda ?? null;
      modelos.set(chave, { m: nome, marca: marcaDoModelo(nome, p.marca), ...(mostrarPreco && preco !== (p.precoVenda ?? null) ? { preco } : {}) });
    }
    if (!modelos.size) continue;
    saida.push({
      id: p.id, nome: limparNome(p.nome), tipo: p.tipo || 'Outro', marca: p.marca || '',
      preco: mostrarPreco ? p.precoVenda ?? null : null,
      foto: p.fotoId ? 'fotos/' + p.fotoId : null,
      modelos: [...modelos.values()].sort((a, b) => natural.compare(a.m, b.m)),
    });
  }
  saida.sort((a, b) => ((ORDEM[a.tipo] ?? 9) - (ORDEM[b.tipo] ?? 9)) || natural.compare(a.nome, b.nome));
  return { loja, whatsapp, mostrarPreco, produtos: saida };
}

export async function versaoCatalogo(db) {
  const r = await db.prepare("SELECT COALESCE(SUM(v), 0) AS v FROM versoes WHERE col IN ('produtos', 'variacoes')").first();
  return r.v;
}
