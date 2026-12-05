CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (col, id));
CREATE TABLE IF NOT EXISTS versoes (col TEXT PRIMARY KEY, v INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fotos (id TEXT PRIMARY KEY, tipo TEXT NOT NULL, dados TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS travas (caminho TEXT PRIMARY KEY, dono TEXT NOT NULL, expira INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tentativas (ip TEXT NOT NULL, em INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tentativas_ip ON tentativas (ip, em);
-- contas dos clientes do catálogo (senha e carrinho ficam fora de "docs")
CREATE TABLE IF NOT EXISTS contas (whats TEXT PRIMARY KEY, cliente_id TEXT NOT NULL, nome TEXT NOT NULL, cidade TEXT NOT NULL, sal TEXT NOT NULL, senha TEXT NOT NULL, carrinho TEXT NOT NULL, criado INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes (token TEXT PRIMARY KEY, whats TEXT NOT NULL, expira INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS vendas_criado ON docs (json_extract(data, '$.criadoEm')) WHERE col = 'vendas';
