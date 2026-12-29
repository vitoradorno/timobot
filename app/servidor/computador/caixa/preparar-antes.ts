// Rodado pelo `timobot atualizar` a partir da pasta da versão NOVA, antes da troca: monta a imagem do computador dos
// bots enquanto a versão de antes continua no ar. Não abre o banco, não limpa nada e nunca apaga a imagem em uso.
//   node servidor/computador/caixa/preparar-antes.js <código da instalação>
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criarCaixa } from "./caixa.ts";
import { Docker, progresso } from "./docker.ts";

const PAPEL = '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="#cfe3fc"/></svg>';

/** A mesma prova do preparo de dentro do app: liga uma caixa descartável e olha a tela. */
async function provar(docker: Docker, imagem: string): Promise<void> {
  const pedido = { espacoId: "", botId: "", pastaTrabalho: "", fuso: "UTC", aparencia: { papelDeParede: PAPEL, cor: "#2f7fe0", escuro: false } };
  const { proc, apagar } = docker.iniciarProva(imagem, pedido.fuso);
  try {
    await (await criarCaixa(proc, pedido)).conferir();
  } finally {
    await apagar();
  }
}

export async function prepararAntes(codigo: string, avisar: (frase: string) => void): Promise<void> {
  const docker = new Docker(codigo);
  // Sem Docker, imagem igual à de agora ou computador que nunca foi preparado: não há o que adiantar.
  if ((await docker.verificar()) !== "falta_preparar" || !(await docker.temVersaoAnterior())) return;
  avisar("Preparando o computador dos bots para a versão nova. Leva alguns minutos");
  let ultimo = "";
  await docker.preparar(
    (linha) => {
      const passo = progresso(linha)?.passo;
      if (passo && passo !== ultimo) avisar(`Computador dos bots: ${(ultimo = passo)}`);
    },
    (imagem) => provar(docker, imagem),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepararAntes(process.argv[2] ?? "", (frase) => console.log(frase)).then(
    () => process.exit(0),
    (erro: unknown) => {
      console.error(erro instanceof Error ? erro.message : erro);
      process.exit(1);
    },
  );
}
