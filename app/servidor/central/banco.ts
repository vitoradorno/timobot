import fs from "node:fs";
import path from "node:path";
import { retomarRestauracao } from "./copias.ts";
import { DatabaseSync } from "node:sqlite";

const MIGRACOES: string[] = [
  `
    CREATE TABLE instalacao (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );

    CREATE TABLE contas (
      id TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      senha TEXT NOT NULL,
      cor TEXT NOT NULL,
      foto TEXT,
      administra INTEGER NOT NULL DEFAULT 0,
      suspensa INTEGER NOT NULL DEFAULT 0,
      comeco TEXT,
      preferencias TEXT NOT NULL DEFAULT '{}',
      ultimo_espaco TEXT,
      criada_em TEXT NOT NULL,
      vista_em TEXT
    );

    -- "pasta" é relativa à raiz dos dados; vazia é a própria raiz.
    CREATE TABLE espacos (
      id TEXT PRIMARY KEY,
      nome TEXT NOT NULL,
      tipo TEXT NOT NULL,
      cor TEXT NOT NULL,
      pasta TEXT NOT NULL,
      criado_em TEXT NOT NULL,
      apagado_em TEXT
    );
    CREATE UNIQUE INDEX idx_espacos_pasta ON espacos (pasta) WHERE apagado_em IS NULL;

    CREATE TABLE membros (
      espaco_id TEXT NOT NULL REFERENCES espacos(id) ON DELETE CASCADE,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      papel TEXT NOT NULL,
      entrou_em TEXT NOT NULL,
      PRIMARY KEY (espaco_id, conta_id)
    );
    CREATE INDEX idx_membros_conta ON membros (conta_id);

    CREATE TABLE sessoes (
      id TEXT PRIMARY KEY,
      hash TEXT NOT NULL UNIQUE,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      lembrar INTEGER NOT NULL,
      aparelho TEXT NOT NULL,
      tipo TEXT NOT NULL,
      local TEXT NOT NULL,
      criada_em TEXT NOT NULL,
      vista_em TEXT NOT NULL,
      cookie_em TEXT NOT NULL,
      expira_em TEXT NOT NULL
    );
    CREATE INDEX idx_sessoes_conta ON sessoes (conta_id);

    CREATE TABLE convites (
      id TEXT PRIMARY KEY,
      hash TEXT NOT NULL UNIQUE,
      espaco_id TEXT NOT NULL REFERENCES espacos(id) ON DELETE CASCADE,
      papel TEXT NOT NULL,
      email TEXT,
      criado_por TEXT NOT NULL REFERENCES contas(id),
      criado_em TEXT NOT NULL,
      expira_em TEXT NOT NULL,
      usado_por TEXT REFERENCES contas(id),
      usado_em TEXT,
      cancelado_em TEXT
    );
    CREATE INDEX idx_convites_espaco ON convites (espaco_id);

    CREATE TABLE redefinicoes (
      hash TEXT PRIMARY KEY,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      criada_em TEXT NOT NULL,
      expira_em TEXT NOT NULL
    );

    -- Aparelhos que recebem aviso com o app fechado.
    CREATE TABLE inscricoes_aviso (
      id TEXT PRIMARY KEY,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
      endereco TEXT NOT NULL UNIQUE,
      chaves TEXT NOT NULL,
      aparelho TEXT NOT NULL,
      criada_em TEXT NOT NULL
    );
    CREATE INDEX idx_inscricoes_conta ON inscricoes_aviso (conta_id);

    CREATE TABLE auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quando TEXT NOT NULL,
      conta_id TEXT,
      espaco_id TEXT,
      texto TEXT NOT NULL
    );
  `,
];

export function abrirBancoCentral(pastaDados: string): DatabaseSync {
  retomarRestauracao(pastaDados);
  const caminho = path.join(pastaDados, "central.db");
  const db = new DatabaseSync(caminho);
  fs.chmodSync(caminho, 0o600);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const { user_version: versao } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = versao; v < MIGRACOES.length; v++) {
    transacao(db, () => db.exec(`${MIGRACOES[v]}; PRAGMA user_version = ${v + 1};`));
  }
  return db;
}

export function transacao<T>(db: DatabaseSync, fazer: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const resultado = fazer();
    db.exec("COMMIT");
    return resultado;
  } catch (erro) {
    db.exec("ROLLBACK");
    throw erro;
  }
}
