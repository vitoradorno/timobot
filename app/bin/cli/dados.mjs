// copia, atualizar e voltar.
import path from "node:path";
import { atualizar as atualizarVersao, gravarAndamento, planejarVolta, TrocaEmAndamento, voltar as voltarVersao } from "../../servidor/central/atualizacao.ts";
import { caminhoDaCopia, criarCopia, estaCifrada, listarCopias, MANUAIS_GUARDADAS, pastaDasCopias, RestauracaoIncompleta, restaurarCopia } from "../../servidor/central/copias.ts";
import { esperarSaude } from "../../servidor/central/servico.ts";
import { aqui, enderecoDeEntrada } from "./local.mjs";
import { andando, atencao, certo, confirmar, escrever, interativo, negrito, nota, perguntar, quando, Recado, tamanho, titulo } from "./tela.mjs";

const MOTIVOS = { automatica: "de todo dia", manual: "feita por você", "antes-de-atualizar": "antes de atualizar", "antes-de-restaurar": "antes de restaurar" };
const AVISO_DE_ACESSOS = "Todo mundo precisa entrar de novo. Confira quem está em cada espaço: quem saiu depois da cópia voltou.";
const limite = () => Number(process.env.TIMOBOT_ESPERA_MS) || 90_000;

async function senhaDaCopia(frase, repetir) {
  if (process.env.TIMOBOT_SENHA_DA_COPIA) return process.env.TIMOBOT_SENHA_DA_COPIA;
  const senha = await perguntar(frase, { segredo: true });
  if (senha.length < 8) throw new Recado("Use uma senha com 8 letras ou mais.");
  if (repetir && senha !== (await perguntar("Repita a senha:", { segredo: true }))) throw new Recado("As duas senhas não são iguais.");
  return senha;
}

export async function copia(argumentos) {
  const contexto = aqui();
  const { lugares, versao } = contexto;
  const [acao = "criar", alvo] = argumentos.soltos;

  if (acao === "criar") {
    const senha = argumentos.tem("--senha") ? await senhaDaCopia("Senha da cópia:", true) : undefined;
    andando("Copiando os dados");
    const feita = await criarCopia(lugares.pastaDados, { motivo: "manual", versao, senha });
    certo(`Cópia pronta (${tamanho(feita.tamanho)})`);
    escrever(`    ${path.join(pastaDasCopias(lugares.pastaDados), feita.arquivo)}`);
    atencao("O arquivo leva a chave do cofre. Guarde como se fosse uma senha.");
    nota(`Das cópias feitas por você, ficam as ${MANUAIS_GUARDADAS} mais novas.`);
    if (!senha) nota("Para uma cópia com senha:  timobot copia criar --senha");
    return;
  }

  const copias = listarCopias(lugares.pastaDados);
  if (acao === "listar") {
    if (!copias.length) return nota("Nenhuma cópia ainda. Faça a primeira:  timobot copia criar");
    titulo("Cópias de segurança");
    copias.forEach((c, i) => {
      escrever(`  ${String(i + 1).padStart(2)}  ${quando(c.criadaEm).padEnd(18)} ${tamanho(c.tamanho).padStart(9)}  ${MOTIVOS[c.motivo]}${c.comSenha ? ", com senha" : ""}`);
    });
    nota(`Ficam em ${pastaDasCopias(lugares.pastaDados)}`);
    nota("Para voltar uma delas:  timobot copia restaurar <número>");
    return;
  }

  if (acao !== "restaurar") throw new Recado("Use: timobot copia criar, listar ou restaurar.");
  if (!alvo) throw new Recado("Diga qual: timobot copia restaurar <número ou arquivo>. A lista: timobot copia listar");
  const escolhida = /^\d{1,3}$/.test(alvo) ? copias[Number(alvo) - 1] : null;
  const arquivo = escolhida ? caminhoDaCopia(lugares.pastaDados, escolhida.arquivo) : path.resolve(alvo);
  if (!arquivo) throw new Recado("Não achei essa cópia. A lista: timobot copia listar");
  const senha = estaCifrada(arquivo) ? await senhaDaCopia("Senha da cópia:", false) : undefined;

  atencao("Tudo que foi feito depois desta cópia sai do Timobot.");
  nota("O que há agora é guardado numa pasta ao lado.");
  if (!(await confirmar("Restaurar?", { sim: argumentos.tem("--sim") }))) {
    if (!interativo()) throw new Recado("Para confirmar sem terminal, use --sim.");
    return nota("Nada mudou.");
  }

  const { servico, instalada } = contexto;
  const estavaLigado = Boolean(instalada) && servico.ligado();
  if (instalada) servico.desligar();
  else if ((await esperarSaude(lugares.porta, { limiteMs: 1500 })) !== null) throw new Recado("Desligue o Timobot antes de restaurar.");
  let restaurada;
  try {
    andando("Conferindo a cópia e trocando os dados");
    restaurada = await restaurarCopia(lugares.pastaDados, arquivo, {
      senha,
      conferirDepois: instalada
        ? async () => {
            servico.ligar();
            const respondeu = await esperarSaude(lugares.porta, { limiteMs: limite() });
            if (respondeu === null) {
              servico.desligar();
              throw new Error("O Timobot não ligou com os dados da cópia.");
            }
          }
        : undefined,
    });
  } catch (falha) {
    if (estavaLigado) servico.ligar();
    throw new Recado(falha instanceof RestauracaoIncompleta ? falha.message : `${falha.message}\n  Os seus dados continuam como estavam.`);
  }
  if (instalada && !estavaLigado) servico.desligar();
  certo("Cópia restaurada");
  atencao(AVISO_DE_ACESSOS);
  nota(`O que havia antes ficou em ${restaurada.guardadoEm}`);
}

export async function atualizar(argumentos) {
  const { lugares, servico } = aqui();
  const pacote = argumentos.valor("--pacote") ?? argumentos.soltos[0];
  if (!pacote) throw new Recado("Diga o arquivo da versão nova: timobot atualizar timobot-1.1.0.tgz");
  const para = /timobot-([\w.-]+)\.tgz$/.exec(pacote)?.[1] ?? "";
  const anotar = (situacao, texto) => gravarAndamento(lugares.pastaDados, { situacao, texto, para });
  const avisar = (frase) => (andando(frase), anotar("andando", frase));
  let feito;
  try {
    feito = await atualizarVersao({ lugares, servico, pacote: path.resolve(pacote), avisar, limiteMs: limite() });
  } catch (falha) {
    if (!(falha instanceof TrocaEmAndamento)) anotar("falhou", String(falha.message).slice(0, 600));
    throw falha;
  }
  anotar("feita", feito.mudou ? `Atualizado para a versão ${feito.para}` : `A versão ${feito.para} já estava instalada`);
  if (!feito.mudou) return certo(`Este pacote é o que já está em uso (${feito.para}). Nada mudou.`);
  certo(feito.consertou ? `Programa consertado (${negrito(feito.para)})` : `Atualizado: ${feito.de} → ${negrito(feito.para)}`);
  nota(`${enderecoDeEntrada(lugares)} · se algo estranhar: timobot voltar`);
}

export async function voltar(argumentos) {
  const { lugares, servico } = aqui();
  const plano = planejarVolta(lugares);
  titulo(`Voltar da versão ${plano.de} para a ${plano.para.versao}`);
  if (plano.precisaRestaurar) {
    atencao("A versão de agora mudou o formato dos dados.");
    nota("Voltar traz os dados de antes da atualização. O que foi feito depois fica guardado ao lado.");
  }
  if (!(await confirmar("Voltar?", { sim: argumentos.tem("--sim") }))) {
    if (!interativo()) throw new Recado("Para confirmar sem terminal, use --sim.");
    return nota("Nada mudou.");
  }
  const { guardadoEm } = await voltarVersao(lugares, servico, plano, limite());
  certo(`Agora na versão ${plano.para.versao}`);
  if (guardadoEm) {
    atencao(AVISO_DE_ACESSOS);
    nota(`Os dados que havia ficaram em ${guardadoEm}`);
  }
}
