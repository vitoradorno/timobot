import type { DatabaseSync } from "node:sqlite";
import type { Migracao } from "./migracoes/tipo.ts";
import { CONVERSAS } from "./migracoes/v6-conversas.ts";
import { SKILLS } from "./migracoes/v7-skills.ts";
import { EMAIL } from "./migracoes/v8-email.ts";

export const MIGRACOES: Migracao[] = [
  {
    versao: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS preferencias (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        dados TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS secoes (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        ordem INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS bots (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        forma TEXT NOT NULL,
        cor TEXT NOT NULL,
        principal INTEGER NOT NULL DEFAULT 0,
        fixado INTEGER NOT NULL DEFAULT 0,
        oculto INTEGER NOT NULL DEFAULT 0,
        secao_id TEXT REFERENCES secoes(id) ON DELETE SET NULL,
        ordem INTEGER NOT NULL DEFAULT 0,
        resumo TEXT NOT NULL DEFAULT '',
        instrucoes TEXT NOT NULL DEFAULT '',
        regras TEXT NOT NULL DEFAULT '[]',
        motor TEXT NOT NULL DEFAULT 'claude',
        modelo TEXT,
        esforco TEXT,
        voz TEXT NOT NULL,
        iniciativa INTEGER NOT NULL DEFAULT 0,
        conectores TEXT NOT NULL DEFAULT '[]',
        nao_lidas INTEGER NOT NULL DEFAULT 0,
        rascunho TEXT NOT NULL DEFAULT '',
        modelo_origem TEXT,
        sugestoes TEXT NOT NULL DEFAULT '[]',
        sessao_claude TEXT,
        sessao_codex TEXT,
        sessao_antigravity TEXT,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS grupos (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        membros TEXT NOT NULL DEFAULT '[]',
        fixado INTEGER NOT NULL DEFAULT 0,
        nao_lidas INTEGER NOT NULL DEFAULT 0,
        rascunho TEXT NOT NULL DEFAULT '',
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mensagens (
        id TEXT PRIMARY KEY,
        conversa_id TEXT NOT NULL,
        autor TEXT NOT NULL,
        bot_id TEXT,
        tipo TEXT NOT NULL,
        texto TEXT NOT NULL DEFAULT '',
        citacao TEXT,
        anexos TEXT NOT NULL DEFAULT '[]',
        pergunta TEXT,
        aprovacao TEXT,
        item_id TEXT,
        evento TEXT,
        reacao TEXT,
        rodada_id TEXT,
        parcial INTEGER NOT NULL DEFAULT 0,
        criada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mensagens_conversa ON mensagens (conversa_id, criada_em);
      CREATE INDEX IF NOT EXISTS idx_mensagens_rodada ON mensagens (rodada_id);

      CREATE TABLE IF NOT EXISTS rodadas (
        id TEXT PRIMARY KEY,
        conversa_id TEXT NOT NULL,
        bot_id TEXT NOT NULL,
        origem TEXT NOT NULL,
        rotina_id TEXT,
        estado TEXT NOT NULL,
        motor TEXT NOT NULL,
        modelo TEXT,
        passos TEXT NOT NULL DEFAULT '[]',
        uso TEXT,
        erro TEXT,
        iniciada_em TEXT NOT NULL,
        terminada_em TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_rodadas_bot ON rodadas (bot_id, iniciada_em);
      CREATE INDEX IF NOT EXISTS idx_rodadas_iniciada ON rodadas (iniciada_em);

      CREATE TABLE IF NOT EXISTS rotinas (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        nome TEXT NOT NULL,
        instrucoes TEXT NOT NULL,
        cron TEXT NOT NULL,
        fuso TEXT NOT NULL,
        quando TEXT NOT NULL,
        ativa INTEGER NOT NULL DEFAULT 1,
        proxima_em TEXT,
        ultima_em TEXT,
        ultimo_estado TEXT,
        criada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rotinas_bot ON rotinas (bot_id);

      CREATE TABLE IF NOT EXISTS memorias (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        texto TEXT NOT NULL,
        origem TEXT NOT NULL,
        criada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memorias_bot ON memorias (bot_id);

      CREATE TABLE IF NOT EXISTS habilidades (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        nome TEXT NOT NULL,
        descricao TEXT NOT NULL,
        conteudo TEXT NOT NULL,
        origem TEXT NOT NULL,
        criada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_habilidades_bot ON habilidades (bot_id);

      CREATE TABLE IF NOT EXISTS referencias (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        nome TEXT NOT NULL,
        tipo TEXT NOT NULL,
        valor TEXT NOT NULL,
        criada_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_referencias_bot ON referencias (bot_id);

      CREATE TABLE IF NOT EXISTS biblioteca (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL,
        tipo TEXT NOT NULL,
        nome TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        mime TEXT NOT NULL,
        tamanho INTEGER NOT NULL DEFAULT 0,
        fixado INTEGER NOT NULL DEFAULT 0,
        arquivo TEXT NOT NULL,
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_biblioteca_bot ON biblioteca (bot_id);

      CREATE TABLE IF NOT EXISTS anexos (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        mime TEXT NOT NULL,
        tamanho INTEGER NOT NULL,
        caminho TEXT NOT NULL,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS permissoes (
        id TEXT PRIMARY KEY,
        bot_id TEXT,
        padrao TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        acao TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conectores_mcp (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        categoria TEXT NOT NULL DEFAULT 'outros',
        endereco TEXT NOT NULL,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cofre (
        id TEXT PRIMARY KEY,
        nome TEXT NOT NULL UNIQUE,
        descricao TEXT NOT NULL DEFAULT '',
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        cifrado TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
    `,
  },
  {
    // Cartão do navegador na conversa, conta com site e usuário no cofre, regra que vale depois de ler dados.
    versao: 2,
    sql: `
      ALTER TABLE mensagens ADD COLUMN navegador TEXT;
      ALTER TABLE cofre ADD COLUMN site TEXT NOT NULL DEFAULT '';
      ALTER TABLE cofre ADD COLUMN usuario TEXT NOT NULL DEFAULT '';
      ALTER TABLE permissoes ADD COLUMN com_dados INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // 1.0: mais de uma pessoa por espaço, chaves de IA, computador completo, canais, gatilhos, busca e páginas com dados.
    versao: 3,
    sql: `
      ALTER TABLE bots ADD COLUMN troca_ia INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE bots ADD COLUMN aprende INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE bots ADD COLUMN computador TEXT NOT NULL DEFAULT 'completo';

      ALTER TABLE grupos ADD COLUMN modo TEXT NOT NULL DEFAULT 'todos';
      ALTER TABLE grupos ADD COLUMN lider_id TEXT;

      ALTER TABLE mensagens ADD COLUMN cartao TEXT;
      ALTER TABLE mensagens ADD COLUMN pessoa_id TEXT;
      ALTER TABLE mensagens ADD COLUMN canal TEXT;

      ALTER TABLE rodadas ADD COLUMN fonte TEXT NOT NULL DEFAULT 'conta';
      ALTER TABLE rodadas ADD COLUMN pessoa_id TEXT;

      ALTER TABLE rotinas ADD COLUMN gatilho TEXT NOT NULL DEFAULT '{"tipo":"horario"}';
      ALTER TABLE rotinas ADD COLUMN conferencia TEXT;
      ALTER TABLE rotinas ADD COLUMN conferencia_marca TEXT;
      ALTER TABLE rotinas ADD COLUMN codigo_chamada TEXT;
      ALTER TABLE rotinas ADD COLUMN uteis INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE rotinas ADD COLUMN nao_uteis INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE rotinas ADD COLUMN pausada_por TEXT;
      ALTER TABLE rotinas ADD COLUMN criada_por TEXT;
      CREATE UNIQUE INDEX idx_rotinas_chamada ON rotinas (codigo_chamada) WHERE codigo_chamada IS NOT NULL;

      CREATE TABLE execucoes_rotina (
        id INTEGER PRIMARY KEY,
        rotina_id TEXT NOT NULL REFERENCES rotinas(id) ON DELETE CASCADE,
        rodada_id TEXT,
        em TEXT NOT NULL,
        resultado TEXT NOT NULL,
        texto TEXT NOT NULL DEFAULT '',
        mensagem_id TEXT
      );
      CREATE INDEX idx_execucoes_rotina ON execucoes_rotina (rotina_id, em);

      -- O que cada pessoa já leu e o que deixou escrito, por conversa.
      CREATE TABLE leitura (
        pessoa_id TEXT NOT NULL,
        conversa_id TEXT NOT NULL,
        nao_lidas INTEGER NOT NULL DEFAULT 0,
        rascunho TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (pessoa_id, conversa_id)
      );

      -- Uma sessão por bot, conversa, motor e credencial. "vista_ate" é a última mensagem que ela conhece.
      CREATE TABLE sessoes_motor (
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        conversa_id TEXT NOT NULL,
        motor TEXT NOT NULL,
        credencial TEXT NOT NULL,
        sessao TEXT,
        vista_ate TEXT,
        atualizada_em TEXT NOT NULL,
        PRIMARY KEY (bot_id, conversa_id, motor, credencial)
      );
      INSERT INTO sessoes_motor (bot_id, conversa_id, motor, credencial, sessao, vista_ate, atualizada_em)
        SELECT b.id, b.id, 'claude', 'conta', b.sessao_claude,
               (SELECT MAX(criada_em) FROM mensagens m WHERE m.conversa_id = b.id), strftime('%Y-%m-%dT%H:%M:%fZ','now')
          FROM bots b WHERE b.sessao_claude IS NOT NULL;
      INSERT INTO sessoes_motor (bot_id, conversa_id, motor, credencial, sessao, vista_ate, atualizada_em)
        SELECT b.id, b.id, 'codex', 'conta', b.sessao_codex,
               (SELECT MAX(criada_em) FROM mensagens m WHERE m.conversa_id = b.id), strftime('%Y-%m-%dT%H:%M:%fZ','now')
          FROM bots b WHERE b.sessao_codex IS NOT NULL;
      INSERT INTO sessoes_motor (bot_id, conversa_id, motor, credencial, sessao, vista_ate, atualizada_em)
        SELECT b.id, b.id, 'antigravity', 'conta', b.sessao_antigravity,
               (SELECT MAX(criada_em) FROM mensagens m WHERE m.conversa_id = b.id), strftime('%Y-%m-%dT%H:%M:%fZ','now')
          FROM bots b WHERE b.sessao_antigravity IS NOT NULL;

      -- Chaves de API do espaço, cifradas com a mesma chave do cofre.
      CREATE TABLE chaves_ia (
        id TEXT PRIMARY KEY,
        provedor TEXT NOT NULL,
        nome TEXT NOT NULL,
        fim TEXT NOT NULL,
        endereco TEXT,
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        cifrado TEXT NOT NULL,
        modelos TEXT NOT NULL DEFAULT '[]',
        modelo_padrao TEXT,
        estado TEXT NOT NULL DEFAULT 'nao_testada',
        aviso TEXT,
        criada_em TEXT NOT NULL,
        usada_em TEXT
      );

      -- Entrada em aplicativo por OAuth: os códigos ficam cifrados.
      CREATE TABLE conectores_acesso (
        conector_id TEXT PRIMARY KEY REFERENCES conectores_mcp(id) ON DELETE CASCADE,
        conta TEXT NOT NULL DEFAULT '',
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        cifrado TEXT NOT NULL,
        expira_em TEXT,
        atualizado_em TEXT NOT NULL
      );
      ALTER TABLE conectores_mcp ADD COLUMN ferramentas TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE conectores_mcp ADD COLUMN estado TEXT NOT NULL DEFAULT 'conectado';
      ALTER TABLE conectores_mcp ADD COLUMN aviso TEXT;
      ALTER TABLE conectores_mcp ADD COLUMN marca TEXT;

      -- Avisos dos bots e pedidos em aberto, para a tela "Para você".
      CREATE TABLE para_voce (
        id TEXT PRIMARY KEY,
        tipo TEXT NOT NULL,
        bot_id TEXT,
        conversa_id TEXT,
        mensagem_id TEXT,
        rotina_id TEXT,
        titulo TEXT NOT NULL,
        texto TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL DEFAULT 'aberto',
        util INTEGER,
        criado_em TEXT NOT NULL,
        resolvido_em TEXT
      );
      CREATE INDEX idx_para_voce_estado ON para_voce (estado, criado_em);
      CREATE INDEX idx_para_voce_mensagem ON para_voce (mensagem_id);
      CREATE TABLE para_voce_vistos (
        item_id TEXT NOT NULL REFERENCES para_voce(id) ON DELETE CASCADE,
        pessoa_id TEXT NOT NULL,
        visto_em TEXT NOT NULL,
        PRIMARY KEY (item_id, pessoa_id)
      );

      -- O que a pessoa preenche nas páginas dos bots.
      ALTER TABLE biblioteca ADD COLUMN guarda_dados INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE dados_paginas (
        item_id TEXT NOT NULL REFERENCES biblioteca(id) ON DELETE CASCADE,
        chave TEXT NOT NULL,
        valor TEXT NOT NULL,
        por TEXT,
        atualizado_em TEXT NOT NULL,
        PRIMARY KEY (item_id, chave)
      );

      CREATE TABLE canais (
        id TEXT PRIMARY KEY,
        tipo TEXT NOT NULL,
        nome TEXT NOT NULL,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        ativo INTEGER NOT NULL DEFAULT 1,
        endereco TEXT,
        iv TEXT,
        tag TEXT,
        cifrado TEXT,
        marca TEXT,
        criado_em TEXT NOT NULL
      );
      CREATE TABLE canais_contatos (
        id TEXT PRIMARY KEY,
        canal_id TEXT NOT NULL REFERENCES canais(id) ON DELETE CASCADE,
        externo TEXT NOT NULL,
        nome TEXT NOT NULL,
        tipo TEXT NOT NULL,
        estado TEXT NOT NULL,
        codigo TEXT,
        ultima_em TEXT,
        criado_em TEXT NOT NULL,
        UNIQUE (canal_id, externo)
      );

      CREATE TABLE gravacoes (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        nome TEXT NOT NULL,
        estado TEXT NOT NULL,
        passos TEXT NOT NULL DEFAULT '[]',
        duracao_ms INTEGER NOT NULL DEFAULT 0,
        habilidade_id TEXT,
        erro TEXT,
        criada_em TEXT NOT NULL
      );

      -- Aprender com as conversas: o que o bot sabe de cada pessoa e o que ele propõe mudar.
      CREATE TABLE perfis (
        pessoa_id TEXT PRIMARY KEY,
        texto TEXT NOT NULL DEFAULT '',
        atualizado_em TEXT NOT NULL
      );
      ALTER TABLE memorias ADD COLUMN usada_em TEXT;
      ALTER TABLE memorias ADD COLUMN fixada INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE habilidades ADD COLUMN usos INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE habilidades ADD COLUMN usada_em TEXT;
      ALTER TABLE habilidades ADD COLUMN atualizada_em TEXT;
      CREATE TABLE revisoes (
        id TEXT PRIMARY KEY,
        bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
        em TEXT NOT NULL,
        mudancas TEXT NOT NULL DEFAULT '[]',
        desfeita_em TEXT
      );
      CREATE INDEX idx_revisoes_bot ON revisoes (bot_id, em);

      -- Busca dentro das conversas, sem diferença de acento.
      CREATE TABLE busca_linhas (
        linha INTEGER PRIMARY KEY,
        mensagem_id TEXT NOT NULL UNIQUE
      );
      CREATE VIRTUAL TABLE busca_mensagens USING fts5(texto, tokenize = "unicode61 remove_diacritics 2");
    `,
  },
  {
    versao: 4,
    // Contato de canal só responde pedido de licença quando o admin marca.
    sql: `ALTER TABLE canais_contatos ADD COLUMN pode_aprovar INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    versao: 5,
    // Quem escreveu por último o que a rotina faz: é por essa pessoa que a rotina responde quando roda sozinha.
    sql: `
      ALTER TABLE rotinas ADD COLUMN escrita_por TEXT;
      UPDATE rotinas SET escrita_por = criada_por;
    `,
  },
  CONVERSAS,
  SKILLS,
  EMAIL,
];

export function rodarMigracoes(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migracoes (
      versao INTEGER PRIMARY KEY,
      aplicada_em TEXT NOT NULL
    );
  `);

  const aplicadas = new Set<number>(
    (db.prepare("SELECT versao FROM migracoes").all() as Array<{ versao: number }>).map((r) => r.versao),
  );

  for (const m of MIGRACOES) {
    if (aplicadas.has(m.versao)) continue;
    db.exec("BEGIN");
    try {
      db.exec(m.sql);
      m.depois?.(db);
      db.prepare("INSERT INTO migracoes (versao, aplicada_em) VALUES (?, ?)").run(
        m.versao,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (erro) {
      db.exec("ROLLBACK");
      throw erro;
    }
  }
}
