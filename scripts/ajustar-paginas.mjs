// Ajuste feito uma vez nas páginas copiadas do sistema antigo.
import { readFileSync, writeFileSync } from 'node:fs';

function trocar(arquivo, de, para) {
  const t = readFileSync(arquivo, 'utf8');
  if (t.split(de).length !== 2) throw new Error(`trecho não encontrado uma única vez em ${arquivo}: ${de.slice(0, 60)}`);
  writeFileSync(arquivo, t.replace(de, () => para));
}

const pdv = new URL('../pdv/public/index.html', import.meta.url);
trocar(pdv, '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js">', '<script src="/db-cloud.js"></script>\n<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js">');
trocar(pdv, 'Sem banco de dados nesta visualização: abra a página no claude.ai para salvar.', 'Sem banco de dados: não é possível salvar.');

const catalogo = new URL('../catalogo/public/index.html', import.meta.url);
const t = readFileSync(catalogo, 'utf8');
const ini = t.indexOf('// --- dados ---'), fim = t.indexOf('})();\n</script>', ini) >= 0 ? t.indexOf('})();\n</script>', ini) : t.indexOf('})();\r\n</script>', ini);
if (ini < 0 || fim < 0) throw new Error('bloco de dados do catálogo não encontrado');
const novo = `// --- dados ---
let versao=null, carregando=false;
async function carregar(){
  if(carregando) return; carregando=true;
  try{
    const r=await fetch('catalogo.json',{cache:'no-store'}); if(!r.ok) throw new Error(r.status);
    const d=await r.json(); D=d; versao=d.versao; P={}; D.produtos.forEach(p=>{ p.modelos.forEach(m=>m.ok=true); P[p.id]=p; });
    // tira do pedido o que acabou no estoque
    let saiu=false; for(const k of Object.keys(cart)){ const i=k.indexOf('|'); const p=P[k.slice(0,i)]; if(!p||!p.modelos.some(m=>m.m===k.slice(i+1))){ delete cart[k]; saiu=true; } }
    if(saiu){ salvar(); toast('Um item do seu pedido esgotou e foi retirado'); }
    $('#loading').hidden=true; montarFiltros(); render();
    if(aberto){ if(P[aberto]) renderModelos(); else fecharTudo(); }
    atualizarTotais();
  }catch(e){ if(versao===null) $('#loading').textContent='Não foi possível carregar os produtos. Atualize a página.'; }
  finally{ carregando=false; }
}
async function conferir(){
  if(document.hidden) return;
  try{ const r=await fetch('versao',{cache:'no-store'}); if(r.ok && (await r.json()).versao!==versao) await carregar(); }catch(e){}
}
carregar(); setInterval(conferir,15000); document.addEventListener('visibilitychange',conferir);
`;
writeFileSync(catalogo, t.slice(0, ini) + novo + t.slice(fim));
console.log('páginas ajustadas');
