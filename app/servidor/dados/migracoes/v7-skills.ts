import type { Migracao } from "./tipo.ts";

/**
 * Skills: uma lista só para o espaço, com liga e desliga por bot. As habilidades que cada bot já tinha entram na
 * lista e continuam ligadas só nele.
 */
export const SKILLS: Migracao = {
  versao: 7,
  sql: `
    CREATE TABLE habilidades_v7 (
      id TEXT PRIMARY KEY,
      -- o que se digita depois da barra; vazio até o código dar um, porque o SQLite não tira acento
      apelido TEXT NOT NULL DEFAULT '',
      nome TEXT NOT NULL,
      descricao TEXT NOT NULL,
      conteudo TEXT NOT NULL,
      -- bot, voce, modelo ou importada
      origem TEXT NOT NULL,
      -- quem criou ou recebeu primeiro; a skill sobrevive ao bot
      bot_id TEXT REFERENCES bots(id) ON DELETE SET NULL,
      -- ligada em todos os bots, inclusive nos que ainda vão nascer
      todos INTEGER NOT NULL DEFAULT 0,
      -- só entra quando a pessoa chama pela barra
      so_manual INTEGER NOT NULL DEFAULT 0,
      -- de onde veio: endereço no GitHub e a versão baixada
      fonte TEXT,
      fonte_versao TEXT,
      -- arquivos de apoio na pasta da skill, fora o SKILL.md, e a marca que prova que ninguém mexeu neles
      arquivos INTEGER NOT NULL DEFAULT 0,
      marca TEXT,
      usos INTEGER NOT NULL DEFAULT 0,
      usada_em TEXT,
      criada_em TEXT NOT NULL,
      atualizada_em TEXT
    );
    INSERT INTO habilidades_v7 (id, nome, descricao, conteudo, origem, bot_id, usos, usada_em, criada_em, atualizada_em)
      SELECT id, nome, descricao, conteudo, origem, bot_id, usos, usada_em, criada_em, atualizada_em FROM habilidades;

    CREATE TABLE habilidades_bots (
      habilidade_id TEXT NOT NULL REFERENCES habilidades_v7(id) ON DELETE CASCADE,
      bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      ligada INTEGER NOT NULL,
      PRIMARY KEY (habilidade_id, bot_id)
    );
    INSERT INTO habilidades_bots (habilidade_id, bot_id, ligada) SELECT id, bot_id, 1 FROM habilidades;

    DROP TABLE habilidades;
    -- O SQLite acompanha a troca de nome na referência de habilidades_bots.
    ALTER TABLE habilidades_v7 RENAME TO habilidades;
    CREATE UNIQUE INDEX idx_habilidades_apelido ON habilidades (apelido) WHERE apelido <> '';
    CREATE TABLE versoes_skills (id INTEGER PRIMARY KEY, habilidade_id TEXT REFERENCES habilidades(id) ON DELETE CASCADE,
      em TEXT NOT NULL, dados TEXT NOT NULL, pacote BLOB NOT NULL);
    CREATE INDEX idx_habilidades_bots_bot ON habilidades_bots (bot_id);
  `,
};
