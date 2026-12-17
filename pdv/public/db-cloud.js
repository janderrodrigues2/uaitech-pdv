// Oferece ao PDV a mesma interface de banco e fotos que ele usava (claude.use), agora sobre o Cloudflare.
(function () {
  const INTERVALO = 5000; // de quanto em quanto tempo procura mudanças feitas em outro aparelho
  const ouvintes = new Set();
  let gravacoes = 0, sincronizando = false, repetir = false, entrando = null;

  const falha = (code, message) => Object.assign(new Error(message), { code });

  async function api(caminho, { method = 'GET', body, tipo } = {}) {
    for (;;) {
      const headers = { 'X-Uai': '1' };
      if (body !== undefined) headers['Content-Type'] = tipo || 'application/json';
      let r;
      try { r = await fetch('/api/' + caminho, { method, headers, body: body === undefined ? undefined : tipo ? body : JSON.stringify(body), credentials: 'same-origin' }); }
      catch (e) { throw falha('unavailable', 'sem internet'); }
      if (r.status === 401 && caminho !== 'login') { await pedirLogin(); continue; }
      const dados = await r.json().catch(() => ({}));
      if (!r.ok) throw falha(dados.code || String(r.status), dados.message || 'erro ' + r.status);
      return dados;
    }
  }

  // ---------- login ----------
  function pedirLogin() {
    if (entrando) return entrando;
    entrando = new Promise(resolve => {
      const tela = document.createElement('div');
      tela.style.cssText = 'visibility:visible;position:fixed;inset:0;z-index:99999;background:#0c0c0c;display:flex;align-items:center;justify-content:center;padding:16px';
      tela.innerHTML = '<form style="background:#fff;border-top:4px solid #e31e35;border-radius:12px;padding:24px;width:100%;max-width:320px;display:grid;gap:12px;font-size:15px">'
        + '<strong style="font-size:20px">Uai Tech</strong>'
        + '<label>Usuário<input name="usuario" autocomplete="username" autocapitalize="none" spellcheck="false" required style="width:100%;box-sizing:border-box;padding:10px;margin-top:4px"></label>'
        + '<label>Senha<input name="senha" type="password" autocomplete="current-password" required style="width:100%;box-sizing:border-box;padding:10px;margin-top:4px"></label>'
        + '<p role="alert" style="color:#b3261e;margin:0" hidden></p>'
        + '<button style="background:#e31e35;color:#fff;border:0;border-radius:8px;padding:12px;font-weight:600">Entrar</button></form>';
      const form = tela.querySelector('form'), aviso = tela.querySelector('p');
      form.addEventListener('submit', async e => {
        e.preventDefault();
        aviso.hidden = true;
        try {
          window.claude.eu = await api('login', { method: 'POST', body: { usuario: form.usuario.value.trim().toLowerCase(), senha: form.senha.value } });
          tela.remove(); entrando = null; resolve();
        } catch (err) { aviso.textContent = err.message; aviso.hidden = false; }
      });
      document.body.appendChild(tela);
      form.usuario.focus();
    });
    return entrando;
  }

  // O index.html começa escondido para o sistema não aparecer antes da tela de login.
  const mostrar = () => document.documentElement?.classList.remove('verificando');

  function botaoSair() {
    const menu = document.getElementById('menu');
    if (!menu) return;
    const quem = document.createElement('div');
    quem.style.cssText = 'padding:8px 16px;font-size:13px;opacity:.7';
    quem.textContent = 'Entrou como ' + (window.claude.eu?.nome || '');
    menu.appendChild(quem);
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Sair';
    b.onclick = async () => { await api('sair', { method: 'POST' }); location.reload(); };
    menu.appendChild(b);
  }

  // ---------- sincronização ----------
  const foto = docs => ({
    docs: docs.map(d => ({ id: d.id, data: () => d.data })),
    size: docs.length,
    metadata: { fromCache: false },
  });

  async function sincronizar() {
    if (sincronizando) { repetir = true; return; }
    sincronizando = true;
    try {
      const versoes = await api('versoes');
      // Busca juntas as listas que mudaram, em vez de uma depois da outra.
      const mudaram = [...ouvintes].filter(o => o.v !== (versoes[o.consulta.col] || 0));
      const antes = gravacoes;
      const respostas = await Promise.all(mudaram.map(o =>
        api('consulta', { method: 'POST', body: o.consulta }).then(r => ({ r }), e => ({ e }))));
      // Se houve gravação enquanto buscava, a resposta pode estar velha: busca de novo.
      if (antes !== gravacoes) repetir = true;
      else mudaram.forEach((o, i) => {
        const { r, e } = respostas[i];
        if (e) { o.erro && o.erro(e); return; }
        if (!ouvintes.has(o)) return;
        o.v = versoes[o.consulta.col] || 0;
        o.cb(foto(r.docs));
      });
    } catch (e) {
      for (const o of ouvintes) if (o.v === null) o.erro && o.erro(e);
    } finally {
      sincronizando = false;
      if (repetir) { repetir = false; agendar(); }
    }
  }

  let marcado = null;
  function agendar() { clearTimeout(marcado); marcado = setTimeout(sincronizar, 50); }
  setInterval(() => { if (!document.hidden && ouvintes.size) sincronizar(); }, INTERVALO);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ouvintes.size) agendar(); });

  async function gravar(caminho, method, body) {
    gravacoes++;
    try { await api('doc/' + caminho, { method, body }); }
    finally { gravacoes++; agendar(); }
  }

  // ---------- banco ----------
  function novoId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  }

  function documento(caminho) {
    const id = caminho.split('/')[1];
    let dono = null;
    return {
      id,
      async get() { const r = await api('doc/' + caminho); return { id, exists: r.exists, data: () => r.exists ? r.data : undefined }; },
      set: dados => gravar(caminho, 'PUT', dados),
      update: dados => gravar(caminho, 'PATCH', dados),
      delete: () => gravar(caminho, 'DELETE'),
      // Trava curta, usada para numerar as vendas. Espera a vez por alguns segundos.
      async acquire({ holder, ttlMs }) {
        dono = holder;
        const limite = Date.now() + ttlMs + 1000;
        for (;;) {
          try { await api('trava/' + caminho, { method: 'POST', body: { dono, ttlMs } }); return; }
          catch (e) { if (e.code !== 'locked' || Date.now() > limite) throw e; await new Promise(ok => setTimeout(ok, 300)); }
        }
      },
    };
  }

  function consulta(q) {
    return {
      where: (campo, op, valor) => consulta({ ...q, where: [...(q.where || []), [campo, op, valor]] }),
      orderBy: (campo, dir) => consulta({ ...q, orderBy: [campo, dir || 'asc'] }),
      limit: n => consulta({ ...q, limit: n }),
      async get() { return foto((await api('consulta', { method: 'POST', body: q })).docs); },
      onSnapshot(cb, erro) {
        const o = { consulta: q, cb, erro, v: null };
        ouvintes.add(o); agendar();
        return () => ouvintes.delete(o);
      },
      doc: id => documento(q.col + '/' + (id || novoId())),
    };
  }

  const db = { collection: col => consulta({ col }), doc: documento };

  // ---------- fotos ----------
  async function reduzir(blob) {
    const img = await createImageBitmap(blob);
    const escala = Math.min(1, 600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(falha('invalid-argument', 'não consegui ler a foto')), 'image/jpeg', 0.85));
  }

  const assets = {
    async upload(arquivo) { return api('fotos', { method: 'POST', body: await reduzir(arquivo), tipo: 'image/jpeg' }); },
  };

  let pronto = null;
  function entrar() {
    if (!pronto) pronto = api('eu').then(eu => { window.claude.eu = eu; }).finally(mostrar).then(botaoSair); // sem internet, mostra a tela com o erro
    return pronto;
  }

  window.claude = {
    api,
    eu: null,
    async use(nome) {
      await entrar();
      return nome === 'db' ? db : nome === 'assets' ? assets : null;
    },
  };
})();
