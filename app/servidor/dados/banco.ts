import { DatabaseSync } from "node:sqlite";
import { rodarMigracoes } from "./migracoes.ts";

export function abrirBanco(caminho: string): DatabaseSync {
  const db = new DatabaseSync(caminho);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  rodarMigracoes(db);
  return db;
}

export function agoraIso(): string {
  return new Date().toISOString();
}

export function lerJson<T>(valor: string | null | undefined, padrao: T): T {
  if (!valor) return padrao;
  try {
    return JSON.parse(valor) as T;
  } catch {
    return padrao;
  }
}
