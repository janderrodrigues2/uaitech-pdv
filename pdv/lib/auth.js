// Login por usuário e senha. Dono e loja têm senha em "secrets" do Cloudflare; funcionários ficam na tabela
// "funcionarios" (senha com PBKDF2). Nada disso vai para o código.
const enc = new TextEncoder();
const DURACAO = 30 * 24 * 3600; // segundos

async function hmac(segredo, texto) {
  const chave = await crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', chave, enc.encode(texto));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
const bytesDe = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));

async function derivar(senha, sal) {
  const k = await crypto.subtle.importKey('raw', enc.encode(String(senha)), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesDe(sal), iterations: 20000 }, k, 256)));
}

export async function novaSenha(senha) {
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { sal, senha: await derivar(senha, sal) };
}

export const RESERVADOS = ['dono', 'loja'];
export const USUARIO_VALIDO = /^[a-z0-9_]{3,20}$/;

const senhaDe = (env, usuario) => usuario === 'dono' ? env.SENHA_DONO : usuario === 'loja' ? env.SENHA_LOJA : null;
const funcionarioDe = (env, usuario) => env.DB.prepare('SELECT usuario, nome, sal, senha, ativo FROM funcionarios WHERE usuario = ?').bind(String(usuario)).first();

export function configurado(env) {
  return !!(env.SESSAO_SEGREDO && env.SESSAO_SEGREDO.length >= 32 && (env.SENHA_DONO || env.SENHA_LOJA));
}

// Devolve { usuario, nome, papel } se usuário e senha conferem; senão null.
export async function conferirSenha(env, usuario, senha) {
  usuario = String(usuario || '').trim().toLowerCase();
  if (RESERVADOS.includes(usuario)) {
    const certa = senhaDe(env, usuario);
    const a = await hmac(env.SESSAO_SEGREDO, String(senha));
    const b = await hmac(env.SESSAO_SEGREDO, String(certa || ''));
    return certa && iguais(a, b) ? { usuario, nome: usuario === 'dono' ? 'Dono' : 'Loja', papel: usuario } : null;
  }
  const f = USUARIO_VALIDO.test(usuario) ? await funcionarioDe(env, usuario) : null;
  const sal = f ? f.sal : '00'.repeat(16); // gasta o mesmo tempo mesmo quando o usuário não existe
  const calc = await derivar(senha, sal);
  return f && f.ativo && iguais(calc, f.senha) ? { usuario, nome: f.nome, papel: 'funcionario' } : null;
}

// A senha entra na assinatura: trocar a senha derruba as sessões antigas.
const assinar = (env, usuario, expira, segredoSenha) => hmac(env.SESSAO_SEGREDO, `${usuario}.${expira}.${segredoSenha}`);

export async function criarCookie(env, usuario) {
  const expira = Math.floor(Date.now() / 1000) + DURACAO;
  const f = RESERVADOS.includes(usuario) ? null : await funcionarioDe(env, usuario);
  const token = `${usuario}.${expira}.${await assinar(env, usuario, expira, f ? f.senha : senhaDe(env, usuario))}`;
  return `sessao=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DURACAO}`;
}

export const cookieVazio = 'sessao=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

// Só para desenvolvimento: exige SEM_SENHA=1 (no .dev.vars) E acesso pelo próprio computador.
// A segunda condição mantém o site publicado protegido mesmo que a variável vá para lá por engano.
const semSenha = (env, request) => env.SEM_SENHA === '1' && ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);

// Devolve { usuario, nome, papel } da sessão, ou null.
export async function usuarioDe(env, request) {
  if (semSenha(env, request)) return { usuario: 'dono', nome: 'Dono', papel: 'dono' };
  if (!configurado(env)) return null;
  const m = /(?:^|;\s*)sessao=([^;]+)/.exec(request.headers.get('Cookie') || '');
  if (!m) return null;
  const [usuario, expira, sig] = m[1].split('.');
  if (!(Number(expira) > Date.now() / 1000)) return null;
  if (RESERVADOS.includes(usuario)) {
    const senha = senhaDe(env, usuario);
    if (!senha || !iguais(sig || '', await assinar(env, usuario, expira, senha))) return null;
    return { usuario, nome: usuario === 'dono' ? 'Dono' : 'Loja', papel: usuario };
  }
  if (!USUARIO_VALIDO.test(usuario || '')) return null;
  const f = await funcionarioDe(env, usuario); // funcionário desativado perde a sessão na hora
  if (!f || !f.ativo || !iguais(sig || '', await assinar(env, usuario, expira, f.senha))) return null;
  return { usuario, nome: f.nome, papel: 'funcionario' };
}
