import type { Canal, ContatoDoCanal } from "@comum/canais";
import type { Aprovacao, ItemBiblioteca, Mensagem } from "@comum/tipos";
import { definirAdaptadorCanais } from "@/estado/canais";
import { chaveOrigem, useDocumentos } from "@/estado/documento";
import { useLoja } from "@/estado/loja";

const LOJA = "papelaria-aurora.com.br";
const MAX = "bot_max";

const atras = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const COMANDO_40_LINHAS = Array.from({ length: 40 }, (_, i) => {
  const n = String(i + 1).padStart(2, "0");
  if (i === 0) return "#!/usr/bin/env bash";
  if (i === 1) return "set -euo pipefail";
  if (i === 2) return 'PASTA="$HOME/documentos/fechamento-2026-12"';
  if (i === 3) return 'mkdir -p "$PASTA/conferido"';
  if (i === 39) return 'echo "Fechamento concluído: $(wc -l < "$PASTA/conferido/resumo.csv") linhas"';
  return `python3 scripts/conferir_lote.py --lote ${n} --entrada "$PASTA/lote_${n}.csv" --saida "$PASTA/conferido/lote_${n}.csv"`;
}).join("\n");

const ROTINA_3_PARAGRAFOS = [
  "Toda segunda-feira às 8h30, abrir a pasta de relatórios da semana anterior, consolidar as vendas por canal e destacar qualquer variação acima de 15% em relação à média dos últimos trinta dias.",
  "Cruzar a lista de pedidos pendentes de entrega com a planilha do financeiro para sinalizar clientes que já pagaram mas ainda não receberam o código de rastreio. Se algum pedido passar de cinco dias úteis sem atualização, colocar no topo do resumo.",
  "Entregar um resumo objetivo aqui na conversa com os três números principais, a tabela de pendências e uma sugestão de ação para cada atraso encontrado, sem enviar mensagem automática para clientes.",
].join("\n\n");

const PARAGRAFO_BASE =
  "Conferir cada pedido emitido na última semana comparando código do cliente, itens faturados, desconto aplicado, prazo prometido na proposta e situação atual no transporte. Quando houver divergência de valor ou atraso na coleta, registrar o motivo provável, o responsável interno e o próximo passo recomendado para a equipe comercial resolver ainda no mesmo dia. ";

const TEXTO_6000_LETRAS = Array.from({ length: 18 }, (_, i) => `Etapa ${i + 1}: ${PARAGRAFO_BASE}`).join("\n\n");

function msgAprovacao(id: string, min: number, aprovacao: Aprovacao): Mensagem {
  return {
    id,
    conversaId: MAX,
    autor: "bot",
    botId: MAX,
    tipo: "aprovacao",
    texto: "",
    citacao: null,
    anexos: [],
    pergunta: null,
    aprovacao,
    itemId: null,
    evento: null,
    cartao: null,
    pessoa: null,
    canal: null,
    reacao: null,
    rodadaId: null,
    parcial: false,
    criadaEm: atras(min),
  };
}

/** Todos os estados do cartão de licença para quem administra. */
export function montarCenaLicencasAdmin() {
  const mensagens: Mensagem[] = [
    msgAprovacao("ap_curto", 14, {
      ferramenta: "terminal:rodar",
      titulo: "Rodar comando no computador",
      detalhe: "Max quer listar os arquivos da pasta de notas fiscais.",
      entrada: { comando: "ls -la ~/documentos/notas-fiscais" },
      decisao: "pendente",
      alcances: [
        { id: "tarefa", rotulo: "Nesta tarefa" },
        { id: "sempre", rotulo: "Sempre permitir" },
      ],
    }),
    msgAprovacao("ap_40linhas", 12, {
      ferramenta: "terminal:rodar",
      titulo: "Rodar roteiro de fechamento",
      detalhe: "Max quer conferir os 40 lotes do fechamento mensal no computador.",
      entrada: { comando: COMANDO_40_LINHAS },
      decisao: "pendente",
      alcances: [{ id: "tarefa", rotulo: "Nesta tarefa" }],
    }),
    msgAprovacao("ap_rotina3p", 10, {
      ferramenta: "rotina:criar",
      titulo: "Criar rotina semanal de vendas",
      detalhe: ROTINA_3_PARAGRAFOS,
      entrada: { nome: "Fechamento semanal", quando: "Segundas às 8:30" },
      decisao: "pendente",
      alcances: [],
    }),
    msgAprovacao("ap_6000", 8, {
      ferramenta: "rotina:criar",
      titulo: "Salvar guia completo de auditoria",
      detalhe: TEXTO_6000_LETRAS,
      entrada: { nome: "Auditoria de pedidos" },
      decisao: "pendente",
      alcances: [],
    }),
    msgAprovacao("ap_cofre", 6, {
      ferramenta: "cofre_terminal:usar",
      titulo: "Usar segredo do cofre",
      detalhe: "Max quer usar a chave CHAVE_WEBHOOK_NOTAS no comando abaixo.",
      entrada: { segredo: "CHAVE_WEBHOOK_NOTAS", comando: 'curl -sS -H "Authorization: Bearer $CHAVE_WEBHOOK_NOTAS" https://api.estudioaurora.com.br/notas' },
      decisao: "pendente",
      alcances: [
        { id: "tarefa", rotulo: "Nesta tarefa" },
        { id: "sempre", rotulo: "Sempre permitir" },
      ],
    }),
    msgAprovacao("ap_trava", 5, {
      ferramenta: "mcp__gmail__enviar",
      titulo: "Enviar e-mail pelo Gmail",
      detalhe: "Max quer mandar o resumo do pedido 48213 para o suporte da Papelaria Aurora.",
      motivo: "Max já leu o anexo nota-fiscal-48213.pdf. Depois disso, nada sai daqui sem você deixar.",
      entrada: {
        para: "suporte@papelaria-aurora.com.br",
        assunto: "Pedido 48213: falta o kit de marcadores",
        corpo: "Olá! Recebemos a entrega do pedido 48213 hoje, mas faltou o kit de marcadores permanentes. Podem verificar o envio complementar?",
      },
      decisao: "pendente",
      alcances: [{ id: "tarefa", rotulo: "Nesta tarefa" }],
    }),
    msgAprovacao("ap_foto", 4, {
      ferramenta: "computador_clicar",
      titulo: "Confirmar clique no site",
      detalhe: `Max quer clicar em "Enviar mensagem" no site ${LOJA}.`,
      motivo: "Max já leu o anexo nota-fiscal-48213.pdf. Depois disso, nada sai daqui sem você deixar.",
      entrada: { elemento: "Enviar mensagem", site: LOJA, endereco: `https://${LOJA}/contato` },
      decisao: "pendente",
      alcances: [
        { id: "tarefa", rotulo: `Em ${LOJA}, nesta tarefa` },
        { id: "sempre", rotulo: `Sempre em ${LOJA}` },
      ],
      foto: { alvo: { x: 0.3438, y: 0.5225, largura: 0.1431, altura: 0.0575 } },
    }),
    msgAprovacao("ap_permitida", 3, {
      ferramenta: "computador_abrir",
      titulo: `Abrir ${LOJA}`,
      detalhe: `Max abriu ${LOJA}/contato para consultar o protocolo do atendimento.`,
      entrada: { endereco: `https://${LOJA}/contato`, site: LOJA },
      decisao: "permitida",
      alcance: "vez",
    }),
    msgAprovacao("ap_negada", 2, {
      ferramenta: "terminal:rodar",
      titulo: "Apagar arquivos temporários",
      detalhe: "Max pediu para limpar a pasta de rascunhos do mês passado.",
      entrada: { comando: "rm -rf ~/documentos/rascunhos-novembro" },
      decisao: "negada",
    }),
    msgAprovacao("ap_sem_resposta", 1, {
      ferramenta: "computador_clicar",
      titulo: "Confirmar envio do formulário",
      detalhe: `Max pediu para confirmar o envio em ${LOJA}/suporte.`,
      entrada: { elemento: "Confirmar", site: LOJA },
      decisao: "expirada",
      porEscrito: false,
    }),
  ];

  useLoja.setState((s) => ({
    mensagensPorConversa: { ...s.mensagensPorConversa, [MAX]: mensagens },
  }));
}

/** Visão de quem é só membro: segredo do cofre sem Permitir e cartão de login sem Guardar no cofre. */
export function montarCenaLicencasMembro() {
  const mensagens: Mensagem[] = [
    msgAprovacao("apm_cofre", 4, {
      ferramenta: "cofre_terminal:usar",
      titulo: "Usar segredo do cofre",
      detalhe: "Max quer usar a chave CHAVE_WEBHOOK_NOTAS para consultar os pedidos do dia.",
      entrada: { segredo: "CHAVE_WEBHOOK_NOTAS", comando: 'curl -sS -H "Authorization: Bearer $CHAVE_WEBHOOK_NOTAS" https://api.estudioaurora.com.br/notas' },
      decisao: "pendente",
      alcances: [
        { id: "tarefa", rotulo: "Nesta tarefa" },
        { id: "sempre", rotulo: "Sempre permitir" },
      ],
    }),
    msgAprovacao("apm_login", 3, {
      ferramenta: "computador_entrar",
      titulo: `Entrar em ${LOJA}`,
      detalhe: "Digite aqui, e não na conversa. Vai direto para a página, e o bot não vê.",
      entrada: { site: LOJA },
      decisao: "pendente",
      foto: { alvo: null },
      login: { site: LOJA, usuario: "beatriz@estudioaurora.com.br", aviso: null },
    }),
    msgAprovacao("apm_clicar", 2, {
      ferramenta: "computador_clicar",
      titulo: "Confirmar clique no site",
      detalhe: `Max quer clicar em "Enviar mensagem" no site ${LOJA}.`,
      entrada: { elemento: "Enviar mensagem", site: LOJA },
      decisao: "pendente",
      alcances: [
        { id: "tarefa", rotulo: `Em ${LOJA}, nesta tarefa` },
        { id: "sempre", rotulo: `Sempre em ${LOJA}` },
      ],
      foto: { alvo: { x: 0.3438, y: 0.5225, largura: 0.1431, altura: 0.0575 } },
    }),
  ];

  useLoja.setState((s) => ({
    mensagensPorConversa: { ...s.mensagensPorConversa, [MAX]: mensagens },
  }));
}

/** Monta um PDF 1.4 válido de 2 páginas em memória para o visor de PDF no ?exemplo. */
function criarPdfDeExemploUrl(): string {
  const escapar = (t: string) => t.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const fluxoPagina = (linhas: Array<{ x: number; y: number; tam: number; texto: string; negrito?: boolean }>) => {
    const corpo = linhas
      .map((l) => `BT /${l.negrito ? "F2" : "F1"} ${l.tam} Tf ${l.x} ${l.y} Td (${escapar(l.texto)}) Tj ET`)
      .join("\n");
    return corpo;
  };

  const p1 = fluxoPagina([
    { x: 56, y: 760, tam: 22, texto: "Proposta Comercial - Papelaria Aurora", negrito: true },
    { x: 56, y: 734, tam: 11, texto: "Emitido em 28 de dezembro de 2026  |  Validade: 15 dias" },
    { x: 56, y: 694, tam: 14, texto: "1. Resumo do escopo", negrito: true },
    { x: 56, y: 672, tam: 11, texto: "Gestao mensal das campanhas, calendario editorial e acompanhamento semanal" },
    { x: 56, y: 656, tam: 11, texto: "dos resultados de vendas por canal com relatorio entregue toda segunda-feira." },
    { x: 56, y: 616, tam: 14, texto: "2. Entregas mensais", negrito: true },
    { x: 72, y: 594, tam: 11, texto: "- 12 publicacoes no feed com roteiro aprovado previamente" },
    { x: 72, y: 576, tam: 11, texto: "- 4 relatorios semanais de leads, investimento e custo por pedido" },
    { x: 72, y: 558, tam: 11, texto: "- Monitoramento diario de estoque e precos nos tres principais canais" },
    { x: 56, y: 514, tam: 14, texto: "3. Investimento", negrito: true },
    { x: 56, y: 492, tam: 11, texto: "Valor mensal: R$ 4.800,00  |  Faturamento no dia 5 de cada mes." },
    { x: 56, y: 60, tam: 10, texto: "Pagina 1 de 2  -  Estudio Aurora" },
  ]);

  const p2 = fluxoPagina([
    { x: 56, y: 760, tam: 18, texto: "4. Cronograma das primeiras quatro semanas", negrito: true },
    { x: 56, y: 726, tam: 11, texto: "Semana 1: levantamento de acesso, metas de vendas e linha editorial." },
    { x: 56, y: 706, tam: 11, texto: "Semana 2: configuracao das rotinas de relatorio e aprovacao das primeiras pecas." },
    { x: 56, y: 686, tam: 11, texto: "Semana 3: entrada no ar das campanhas de busca e acompanhamento diario." },
    { x: 56, y: 666, tam: 11, texto: "Semana 4: revisao completa dos indicadores e ajuste do mes seguinte." },
    { x: 56, y: 60, tam: 10, texto: "Pagina 2 de 2  -  Estudio Aurora" },
  ]);

  const objetos = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >> endobj",
    "4 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >> endobj",
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    "6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj",
    `7 0 obj << /Length ${p1.length} >> stream\n${p1}\nendstream endobj`,
    `8 0 obj << /Length ${p2.length} >> stream\n${p2}\nendstream endobj`,
  ];

  let saida = "%PDF-1.4\n";
  const pos: number[] = [0];
  for (const obj of objetos) {
    pos.push(saida.length);
    saida += `${obj}\n`;
  }
  const inicioXref = saida.length;
  saida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < pos.length; i++) {
    saida += `${String(pos[i]).padStart(10, "0")} 00000 n \n`;
  }
  saida += `trailer << /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF`;
  return `data:application/pdf;base64,${btoa(saida)}`;
}

/** Abre um PDF de 2 páginas no visor de documentos para o modo ?exemplo=pdf. */
export function montarCenaPdf() {
  const url = criarPdfDeExemploUrl();
  const pdfItem: ItemBiblioteca = {
    id: "item_pdf_proposta",
    botId: "bot_teo",
    tipo: "arquivo",
    nome: "proposta-papelaria-aurora-2026.pdf",
    descricao: "Proposta comercial com escopo e cronograma.",
    mime: "application/pdf",
    tamanho: 142_800,
    fixado: false,
    guardaDados: false,
    url,
    criadoEm: atras(25),
    atualizadoEm: atras(25),
  };

  useDocumentos.setState((s) => ({
    entradas: {
      ...s.entradas,
      [chaveOrigem({ item: pdfItem.id })]: {
        estado: "pronto",
        previa: { tipo: "pdf", paginas: 2, largura: 595, altura: 842 },
      },
    },
  }));

  useLoja.setState((s) => ({
    itensBiblioteca: [pdfItem, ...s.itensBiblioteca.filter((i) => i.id !== pdfItem.id)],
    itemVisorAbertoId: pdfItem.id,
  }));
}

/** Dados de exemplo para a aba Canais (Telegram e WhatsApp com contatos, chave de aprovação, grupo e bloqueado). */
export function ligarCanaisDeExemplo() {
  let canais: Canal[] = [
    {
      id: "can_tg_1",
      tipo: "telegram",
      nome: "Atendimento da Aurora",
      botId: "bot_clara",
      estado: "ligado",
      aviso: null,
      endereco: "@aurora_atendimento_bot",
      codigoQr: null,
      ativo: true,
      fimSegredo: "…9k4P",
      pedidosAbertos: 1,
      contatosPermitidos: 5,
      criadoEm: atras(60 * 24 * 12),
    },
    {
      id: "can_wa_1",
      tipo: "whatsapp",
      nome: "WhatsApp da Loja",
      botId: "bot_bento",
      estado: "ligado",
      aviso: null,
      endereco: "+55 11 98412-0039",
      codigoQr: null,
      ativo: true,
      pedidosAbertos: 0,
      contatosPermitidos: 2,
      criadoEm: atras(60 * 24 * 5),
    },
  ];

  const contatos: Record<string, ContatoDoCanal[]> = {
    can_tg_1: [
      {
        id: "ct_ped_1",
        canalId: "can_tg_1",
        nome: "Lucas Ferreira",
        tipo: "pessoa",
        estado: "pedindo",
        podeAprovar: false,
        codigo: "A7K2M9",
        expiraEm: new Date(Date.now() + 42 * 60_000).toISOString(),
        ultimaEm: atras(4),
      },
      {
        id: "ct_1",
        canalId: "can_tg_1",
        nome: "Mariana Costa",
        tipo: "pessoa",
        estado: "permitido",
        podeAprovar: true,
        codigo: null,
        ultimaEm: atras(18),
      },
      {
        id: "ct_2",
        canalId: "can_tg_1",
        nome: "Beatriz Albuquerque dos Santos Vasconcelos de Oliveira",
        tipo: "pessoa",
        estado: "permitido",
        podeAprovar: true,
        codigo: null,
        ultimaEm: atras(95),
      },
      {
        id: "ct_3",
        canalId: "can_tg_1",
        nome: "Rafael Nogueira",
        tipo: "pessoa",
        estado: "permitido",
        podeAprovar: false,
        codigo: null,
        ultimaEm: atras(60 * 5),
      },
      {
        id: "ct_4",
        canalId: "can_tg_1",
        nome: "Grupo Comercial Aurora",
        tipo: "grupo",
        estado: "permitido",
        podeAprovar: false,
        codigo: null,
        ultimaEm: atras(60 * 9),
      },
      {
        id: "ct_5",
        canalId: "can_tg_1",
        nome: "Número desconhecido (+55 11 98765-4321)",
        tipo: "pessoa",
        estado: "bloqueado",
        podeAprovar: false,
        codigo: null,
        ultimaEm: atras(60 * 24 * 3),
      },
      {
        id: "ct_6",
        canalId: "can_tg_1",
        nome: "Guilherme Prado",
        tipo: "pessoa",
        estado: "permitido",
        podeAprovar: false,
        codigo: null,
        ultimaEm: atras(60 * 24 * 4),
      },
    ],
    can_wa_1: [
      {
        id: "ct_w1",
        canalId: "can_wa_1",
        nome: "Marina Duarte",
        tipo: "pessoa",
        estado: "permitido",
        podeAprovar: true,
        codigo: null,
        ultimaEm: atras(32),
      },
      {
        id: "ct_w2",
        canalId: "can_wa_1",
        nome: "Equipe de Entregas",
        tipo: "grupo",
        estado: "permitido",
        podeAprovar: false,
        codigo: null,
        ultimaEm: atras(60 * 14),
      },
    ],
  };

  definirAdaptadorCanais({
    listar: async () => canais,
    criar: async (dados) => {
      const novo: Canal = {
        id: `can_${Date.now()}`,
        tipo: dados.tipo,
        nome: dados.nome ?? (dados.tipo === "telegram" ? "Novo Telegram" : "Novo WhatsApp"),
        botId: dados.botId,
        estado: "ligado",
        aviso: null,
        endereco: dados.tipo === "telegram" ? "@novo_bot" : "+55 11 90000-0000",
        codigoQr: null,
        ativo: true,
        criadoEm: atras(0),
      };
      canais = [...canais, novo];
      contatos[novo.id] = [];
      return novo;
    },
    atualizar: async (id, dados) => {
      canais = canais.map((c) => (c.id === id ? { ...c, ...dados, estado: dados.ativo === false ? "desligado" : "ligado" } : c));
      return canais.find((c) => c.id === id)!;
    },
    remover: async (id) => {
      canais = canais.filter((c) => c.id !== id);
      delete contatos[id];
    },
    contatos: async (canalId) => contatos[canalId] ?? [],
    atualizarContato: async (contatoId, mudanca) => {
      for (const lista of Object.values(contatos)) {
        const idx = lista.findIndex((c) => c.id === contatoId);
        if (idx !== -1) {
          lista[idx] = { ...lista[idx], ...mudanca };
          return lista[idx];
        }
      }
      throw new Error("Contato não encontrado.");
    },
  });
}
