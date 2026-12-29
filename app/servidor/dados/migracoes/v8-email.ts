import type { Migracao } from "./tipo.ts";

/** Rotina que começa quando chega e-mail, e a memória do que já foi recebido, que antes morria com o servidor. */
export const EMAIL: Migracao = {
  versao: 8,
  sql: `
    CREATE TABLE contas_email (
      id TEXT PRIMARY KEY,
      endereco TEXT NOT NULL,
      servidor TEXT NOT NULL,
      porta INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      -- a senha de app, cifrada com a mesma chave do cofre
      iv TEXT NOT NULL,
      tag TEXT NOT NULL,
      cifrado TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'conectada',
      aviso TEXT,
      criada_por TEXT,
      criada_em TEXT NOT NULL,
      conferida_em TEXT
    );
    -- Até onde cada rotina já olhou na caixa dela.
    ALTER TABLE rotinas ADD COLUMN email_marca TEXT;

    -- Chamadas e e-mails que já viraram tarefa: chegar de novo não repete o trabalho.
    CREATE TABLE gatilhos_vistos (
      rotina_id TEXT NOT NULL REFERENCES rotinas(id) ON DELETE CASCADE,
      marca TEXT NOT NULL,
      em TEXT NOT NULL,
      PRIMARY KEY (rotina_id, marca)
    );
    CREATE INDEX idx_gatilhos_vistos_em ON gatilhos_vistos (em);
    CREATE TABLE gatilhos_fila (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rotina_id TEXT NOT NULL REFERENCES rotinas(id) ON DELETE CASCADE,
      origem TEXT NOT NULL DEFAULT 'email',
      contexto TEXT NOT NULL,
      meta TEXT,
      rodada_id TEXT,
      criada_em TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX idx_gatilhos_fila ON gatilhos_fila(rotina_id, id);
    CREATE UNIQUE INDEX idx_contas_email ON contas_email(endereco COLLATE NOCASE);
  `,
};
