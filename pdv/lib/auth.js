// Login por usuário e senha. As senhas ficam em "secrets" do Cloudflare, nunca no código.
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

const senhaDe = (env, usuario) => usuario === 'dono' ? env.SENHA_DONO : usuario === 'loja' ? env.SENHA_LOJA : null;

export function configurado(env) {
  return !!(env.SESSAO_SEGREDO && env.SESSAO_SEGREDO.length >= 32 && (env.SENHA_DONO || env.SENHA_LOJA));
}

export async function conferirSenha(env, usuario, senha) {
  const certa = senhaDe(env, usuario);
  const a = await hmac(env.SESSAO_SEGREDO, String(senha));
  const b = await hmac(env.SESSAO_SEGREDO, String(certa || ''));
  return !!certa && iguais(a, b);
}

// A senha entra na assinatura: trocar a senha derruba as sessões antigas.
const assinar = (env, usuario, expira) => hmac(env.SESSAO_SEGREDO, `${usuario}.${expira}.${senhaDe(env, usuario)}`);

export async function criarCookie(env, usuario) {
  const expira = Math.floor(Date.now() / 1000) + DURACAO;
  const token = `${usuario}.${expira}.${await assinar(env, usuario, expira)}`;
  return `sessao=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DURACAO}`;
}

export const cookieVazio = 'sessao=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';

// Só para desenvolvimento: exige SEM_SENHA=1 (no .dev.vars) E acesso pelo próprio computador.
// A segunda condição mantém o site publicado protegido mesmo que a variável vá para lá por engano.
const semSenha = (env, request) => env.SEM_SENHA === '1' && ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);

export async function usuarioDe(env, request) {
  if (semSenha(env, request)) return 'dono';
  if (!configurado(env)) return null;
  const m = /(?:^|;\s*)sessao=([^;]+)/.exec(request.headers.get('Cookie') || '');
  if (!m) return null;
  const [usuario, expira, sig] = m[1].split('.');
  if (!senhaDe(env, usuario) || !(Number(expira) > Date.now() / 1000)) return null;
  return iguais(sig || '', await assinar(env, usuario, expira)) ? usuario : null;
}
