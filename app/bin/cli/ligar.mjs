// abrir, estado, ligar, desligar, reiniciar e registro.
import { execFileSync, spawn } from "node:child_process";
import os from "node:os";
import { listarCopias } from "../../servidor/central/copias.ts";
import { caminhoDoRegistro, esperarSaude } from "../../servidor/central/servico.ts";
import { descobrirDocker } from "../../servidor/computador/caixa/docker.ts";
import { aqui, enderecoDeEntrada, lerCentral, ultimasLinhas } from "./local.mjs";
import { apagado, atencao, certo, erro, escrever, negrito, nota, quando, Recado, titulo } from "./tela.mjs";

function exigirInstalado({ instalada }) {
  if (!instalada) throw new Recado("O Timobot não está instalado nesta conta. Rode o instalar.sh.");
}

/** Sem isto, num servidor, o Timobot desliga quando a pessoa sai do SSH. Só explica: ligar pede `sudo`. */
export function avisarSobreLinger(servico) {
  if (servico.tipo !== "systemd") return;
  try {
    const usuario = os.userInfo().username;
    const estado = execFileSync("loginctl", ["show-user", usuario, "-p", "Linger"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
    if (estado.trim() === "Linger=no") {
      atencao("O Timobot desliga quando você sai desta conta do sistema.");
      nota(`Para ele continuar ligado, rode uma vez:  sudo loginctl enable-linger ${usuario}`);
    }
  } catch {
    // Sem loginctl não há o que explicar.
  }
}

export function mostrarRegistroDaFalha(lugares) {
  const linhas = ultimasLinhas(caminhoDoRegistro(lugares), 8);
  if (linhas.length) {
    escrever();
    for (const linha of linhas) escrever(`    ${apagado(linha.slice(0, 160))}`);
  }
  nota("Para mandar a quem ajuda:  timobot diagnostico");
}

async function ligarEConferir(contexto, agir) {
  const { lugares, versao } = contexto;
  agir();
  if ((await esperarSaude(lugares.porta, { versao, limiteMs: Number(process.env.TIMOBOT_ESPERA_MS) || 60_000 })) === null) {
    erro("O Timobot não respondeu.");
    mostrarRegistroDaFalha(lugares);
    process.exitCode = 1;
    return false;
  }
  certo(`Ligado em ${negrito(enderecoDeEntrada(lugares))}`);
  return true;
}

export async function ligar() {
  const contexto = aqui();
  exigirInstalado(contexto);
  if (await ligarEConferir(contexto, () => contexto.servico.ligar())) avisarSobreLinger(contexto.servico);
}

export async function reiniciar() {
  const contexto = aqui();
  exigirInstalado(contexto);
  await ligarEConferir(contexto, () => contexto.servico.reiniciar());
}

export async function desligar() {
  const contexto = aqui();
  exigirInstalado(contexto);
  contexto.servico.desligar();
  certo("Desligado. Para ligar de novo:  timobot ligar");
}

export async function estado() {
  const contexto = aqui();
  const { lugares, servico, versao } = contexto;
  titulo(`Timobot ${versao}`);
  const respondendo = (await esperarSaude(lugares.porta, { limiteMs: 2000 })) !== null;
  const comoVolta = process.env.TIMOBOT_CONTEINER
    ? "Ligado, e o Docker liga de novo se cair"
    : servico.tipo === "solto" ? "Ligado (não volta sozinho depois de reiniciar a máquina)" : "Ligado, e liga junto com o computador";
  if (respondendo) certo(comoVolta);
  else erro("Desligado. Para ligar:  timobot ligar");

  const { contas, endereco } = lerCentral(lugares.pastaDados);
  if (endereco) certo(`Endereço: ${endereco}`);
  else certo(`Endereço: http://localhost:${lugares.porta} (só nesta máquina)`);
  if (contas) certo(contas === 1 ? "1 conta" : `${contas} contas`);
  else atencao("Falta criar a primeira conta:  timobot abrir");

  const [copia] = listarCopias(lugares.pastaDados);
  if (copia) certo(`Última cópia de segurança: ${quando(copia.criadaEm)}`);
  else atencao("Nenhuma cópia de segurança ainda:  timobot copia criar");

  if (await descobrirDocker()) certo("Docker pronto para o computador dos bots e o HTTPS");
  else atencao("Sem Docker: os bots usam só o navegador, e não há HTTPS próprio");
  if (!respondendo) process.exitCode = 1;
}

/** O código da primeira conta aparece no registro quando o Timobot está aberto para fora. */
function codigoNoRegistro(lugares) {
  const achados = ultimasLinhas(caminhoDoRegistro(lugares), 400).join("\n").match(/#codigo=[A-Z0-9]{5}-[A-Z0-9]{5}/g);
  return achados?.at(-1) ?? null;
}

export async function abrir() {
  const contexto = aqui();
  const { lugares } = contexto;
  if ((await esperarSaude(lugares.porta, { limiteMs: 2000 })) === null) {
    exigirInstalado(contexto);
    if (!(await ligarEConferir(contexto, () => contexto.servico.ligar()))) return;
  }
  const { contas, endereco } = lerCentral(lugares.pastaDados);
  const base = endereco ?? `http://localhost:${lugares.porta}`;
  const codigo = !contas && endereco ? codigoNoRegistro(lugares) : null;
  const destino = codigo ? `${base}/${codigo}` : base;
  escrever(`\n  ${negrito(destino)}\n`);
  if (codigo) nota("Este endereço cria a primeira conta. Não passe adiante.");

  const temTela = process.platform === "darwin" || process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
  if (!temTela) {
    nota("Esta máquina não tem tela. Se o Timobot está num servidor, no seu computador rode:");
    nota(`ssh -L ${lugares.porta}:127.0.0.1:${lugares.porta} ${os.userInfo().username}@SEU-SERVIDOR`);
    nota(`e abra http://localhost:${lugares.porta}`);
    return;
  }
  const programa = spawn(process.platform === "darwin" ? "open" : "xdg-open", [destino], { stdio: "ignore", detached: true });
  programa.on("error", () => nota("Copie o endereço acima e cole no navegador."));
  programa.unref();
}

export async function registro(argumentos) {
  const { lugares } = aqui();
  const arquivo = caminhoDoRegistro(lugares);
  const quantas = Number(argumentos.valor("-n")) || 60;
  const linhas = ultimasLinhas(arquivo, quantas);
  if (!linhas.length) return nota("O registro está vazio.");
  for (const linha of linhas) escrever(linha);
  if (argumentos.tem("--seguir")) spawn("tail", ["-n", "0", "-f", arquivo], { stdio: "inherit" });
}
