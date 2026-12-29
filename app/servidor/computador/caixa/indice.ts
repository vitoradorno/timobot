import { freemem } from "node:os";
import type { EstadoDaCaixa } from "../../../compartilhado/computador.ts";
import { criarCaixa } from "./caixa.ts";
import { Docker, progresso } from "./docker.ts";
import type { CaixaDoBot, GerenciadorDeCaixas, PedidoDeCaixa } from "./tipos.ts";

type Vaga = { caixa: CaixaDoBot; uso: number; presas: number };
type DockerUsado = Pick<Docker, "verificar" | "preparar" | "versao" | "esquecer"> &
  Partial<Pick<Docker, "limpar" | "temVersaoAnterior" | "navegadorVencido">>;
const chave = (espaco: string, bot: string) => JSON.stringify([espaco, bot]);
const textos = {
  sem_docker: "Instale ou ligue o Docker para usar o computador completo. O navegador continua disponível.",
  falta_preparar: "Prepare o computador para usar os programas e a área de trabalho.",
  pronta: "O computador está pronto.",
  preparando: "Preparando o computador. Você pode continuar usando o app.",
};
/** Uma caixa com o Chrome aberto usa perto disso. Com menos, o sistema começa a matar programas, e o Timobot pode ser um deles. */
const MEMORIA_PARA_LIGAR = 1024 ** 3;
const PAPEL_DA_PROVA = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="#cfe3fc"/></svg>';

/** Liga uma caixa descartável com a imagem nova e olha a tela. Foi a falta disto que deixou uma imagem sem tela ir para o ar. */
async function provarImagem(docker: Docker, imagem: string) {
  const pedido = { espacoId: "", botId: "", pastaTrabalho: "", fuso: "UTC", aparencia: { papelDeParede: PAPEL_DA_PROVA, cor: "#2f7fe0", escuro: false } };
  const { proc, apagar } = docker.iniciarProva(imagem, pedido.fuso);
  try {
    const caixa = await criarCaixa(proc, pedido);
    await caixa.conferir();
  } finally { await apagar(); }
}

export function criarGerenciadorDeCaixas(
  instalacao: string,
  opcoes: {
    docker?: DockerUsado;
    criar?: (p: PedidoDeCaixa) => Promise<CaixaDoBot>;
    descansoMs?: number;
    memoriaLivre?: () => number;
  } = {},
): GerenciadorDeCaixas {
  const real = new Docker(instalacao);
  const docker: DockerUsado = opcoes.docker ?? real;
  const provar = (imagem: string) => provarImagem(real, imagem);
  // Só o Linux conta a memória que dá para usar de verdade. No Mac e no Windows o Docker roda numa máquina à parte.
  const memoriaLivre = opcoes.memoriaLivre ?? (() => process.platform === "linux" ? freemem() : Infinity);
  const criar = opcoes.criar ?? (async (p) => criarCaixa(await real.iniciar(p), p));
  const descanso = opcoes.descansoMs ?? 600000;
  const vagas = new Map<string, Vaga>();
  const ouvintes = new Set<(e: EstadoDaCaixa) => void>();
  let estado: EstadoDaCaixa = {
    situacao: "sem_docker", texto: textos.sem_docker, andamento: null, passo: null,
    versaoDaImagem: null, vagas: { usadas: 0, total: 3 },
  };
  let fila = Promise.resolve();
  let preparo: Promise<void> | undefined;
  let renovacao: Promise<void> | undefined;
  let relogio: NodeJS.Timeout | undefined;
  function enfileirar<T>(fn: () => Promise<T>) {
    const vez = fila.then(fn);
    fila = vez.then(() => {}, () => {});
    return vez;
  }
  function mudar(dados: Partial<EstadoDaCaixa> = {}) {
    estado = { ...estado, ...dados, vagas: { usadas: vagas.size, total: 3 } };
    for (const fn of ouvintes) fn(estado);
    clearTimeout(relogio);
    const tempos = [...vagas.values()].filter((v) => !v.presas).map((v) => v.uso + descanso);
    if (tempos.length) {
      relogio = setTimeout(() => {
        void enfileirar(async () => {
          for (const [id, v] of vagas) {
            if (!v.presas && Date.now() - v.uso >= descanso) await desligar(id, v);
          }
          mudar();
        });
      }, Math.max(1, Math.min(...tempos) - Date.now())).unref();
    }
  }
  function retirar(id: string, vaga: Vaga) {
    if (vagas.get(id) !== vaga) return;
    vagas.delete(id);
    mudar();
  }
  async function desligar(id: string, vaga: Vaga) {
    await vaga.caixa.desligar();
    retirar(id, vaga);
  }
  async function verificar() {
    if (preparo) return estado;
    const situacao = await docker.verificar().catch(() => "sem_docker" as const);
    if (!preparo) mudar({ situacao, texto: textos[situacao], andamento: null, passo: null, versaoDaImagem: docker.versao });
    return estado;
  }
  async function preparar() {
    try {
      await renovacao;
      const situacao = await docker.verificar();
      if (situacao === "sem_docker") throw new Error(textos.sem_docker);
      if (situacao !== "pronta") {
        mudar({ situacao: "preparando", andamento: 0, passo: "Iniciando", texto: textos.preparando });
        await docker.preparar((linha) => {
          const passo = progresso(linha);
          if (passo && passo.andamento > (estado.andamento ?? 0)) mudar(passo);
        }, provar);
        void docker.limpar?.().catch(() => {});
      }
      mudar({ situacao: "pronta", texto: textos.pronta, andamento: 1, passo: null, versaoDaImagem: docker.versao });
    } catch (erro) {
      const texto = erro instanceof Error && /^(Libere|Instale|O Docker)/.test(erro.message) ?
        erro.message : "Não foi possível preparar o computador. Confira a internet e tente de novo.";
      mudar({ situacao: texto === textos.sem_docker ? "sem_docker" : "erro", texto, andamento: null, passo: null });
      throw new Error(texto);
    }
  }
  function comecarPreparo() {
    return preparo ??= preparar().finally(() => { preparo = undefined; });
  }
  async function renovar() {
    if (!await docker.navegadorVencido?.()) return;
    await docker.preparar(() => {}, provar);
    await docker.limpar?.();
  }
  async function desligarParada() {
    const antiga = [...vagas].filter(([, v]) => !v.presas).sort((a, b) => a[1].uso - b[1].uso)[0];
    if (antiga) await desligar(...antiga);
    return !!antiga;
  }
  return {
    estado: () => estado,
    aoMudar(fn) {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    verificar,
    preparar: comecarPreparo,
    async aoLigar() {
      const { situacao } = await verificar();
      if (situacao === "pronta") await docker.limpar?.();
      // Quem já tinha o computador e atualizou o Timobot não precisa pedir de novo.
      else if (situacao === "falta_preparar" && await docker.temVersaoAnterior?.()) await comecarPreparo();
    },
    async renovarNavegador() {
      if (preparo || vagas.size || estado.situacao !== "pronta" || memoriaLivre() < 2 * MEMORIA_PARA_LIGAR) return;
      // Em silêncio e sem mexer no estado: se falhar, os bots continuam com a imagem que já funciona.
      await (renovacao ??= renovar().catch(() => {}).finally(() => { renovacao = undefined; }));
    },
    ligar(p) {
      return enfileirar(async () => {
        const id = chave(p.espacoId, p.botId);
        const existente = vagas.get(id);
        if (existente) {
          existente.uso = Date.now();
          return existente.caixa;
        }
        if (estado.situacao !== "pronta" && (await verificar()).situacao !== "pronta") throw new Error(estado.texto);
        if (vagas.size >= 3 && !await desligarParada()) {
          throw new Error("Os três computadores estão em uso. Aguarde uma vaga e tente de novo.");
        }
        while (memoriaLivre() < MEMORIA_PARA_LIGAR) {
          if (!await desligarParada()) {
            throw new Error("A máquina está com pouca memória livre. Feche outros programas ou espere uma tarefa terminar e tente de novo.");
          }
        }
        const caixa = await criar(p);
        const vaga = { caixa, uso: Date.now(), presas: 0 };
        vagas.set(id, vaga);
        caixa.aoCair(() => retirar(id, vaga));
        mudar();
        return caixa;
      });
    },
    obter: (espaco, bot) => vagas.get(chave(espaco, bot))?.caixa ?? null,
    segurar(espaco, bot) {
      const vaga = vagas.get(chave(espaco, bot));
      if (!vaga) return () => {};
      vaga.presas++;
      let solta = false;
      return () => {
        if (solta) return;
        solta = true;
        vaga.presas--;
        vaga.uso = Date.now();
        mudar();
      };
    },
    esquecer(espaco, bot) {
      return enfileirar(async () => {
        const id = chave(espaco, bot), vaga = vagas.get(id);
        if (vaga) await desligar(id, vaga);
        await docker.esquecer(espaco, bot);
      });
    },
    desligarTodas() {
      return enfileirar(async () => {
        await Promise.all([...vagas].map(([id, vaga]) => desligar(id, vaga)));
      });
    },
  };
}
