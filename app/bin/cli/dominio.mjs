// timobot dominio: o mesmo cartão "Endereço" da tela, pelo terminal. Quem liga o HTTPS é o servidor; aqui só se pede
// e se acompanha.
import path from "node:path";
import { abrirBancoCentral } from "../../servidor/central/banco.ts";
import { andamentoGuardado, enderecoGuardado, pedirEndereco } from "../../servidor/central/dominio.ts";
import { esperarSaude } from "../../servidor/central/servico.ts";
import { aqui, lerCentral } from "./local.mjs";
import { andando, atencao, certo, erro, escrever, negrito, nota, perguntar, Recado, titulo } from "./tela.mjs";

const FALHAS = new Set(["portas_fechadas", "porta_ocupada", "certificado_recusado", "sem_docker", "falhou"]);

export function mostrarRegistros(andamento) {
  titulo("Crie no seu provedor de DNS");
  const largura = Math.max(6, ...andamento.registros.map((r) => r.nome.length + 2));
  escrever(`  ${"Tipo".padEnd(6)}${"Nome".padEnd(largura)}Valor`);
  for (const r of andamento.registros) escrever(`  ${negrito(r.tipo.padEnd(6))}${negrito(r.nome.padEnd(largura))}${negrito(r.valor)}`);
  nota(`No domínio ${andamento.zona}. Na Cloudflare, deixe a nuvem cinza.`);
  escrever();
}

function mostrarPortas() {
  nota("Abra as portas 80 e 443 em dois lugares:");
  nota("1. No painel do provedor (Oracle: Security List · AWS: Security Group · Azure: NSG · Google: Firewall).");
  nota("2. Na própria máquina (Ubuntu: sudo ufw allow 80,443/tcp).");
}

async function acompanhar(db, pedidoId, limiteMs) {
  let ultimoTexto = "";
  let mostrou = false;
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    const a = andamentoGuardado(db);
    if (a?.pedidoId === pedidoId) {
      if (!mostrou && a.registros.length) {
        mostrarRegistros(a);
        nota("Confiro sozinho. Pode sair com Ctrl+C: o Timobot continua. Para ver de novo: timobot dominio");
        mostrou = true;
      }
      if (a.texto && a.texto !== ultimoTexto && !FALHAS.has(a.fase)) andando((ultimoTexto = a.texto));
      if (a.fase === "pronto") {
        certo(`Pronto: ${negrito(enderecoGuardado(db))}`);
        if (a.semConfirmacaoDeFora) atencao("Não consegui testar de fora. Abra no celular, sem o Wi-Fi daqui, para conferir.");
        nota("Quem tem o endereço vê a tela de entrada. Confira quem tem conta: timobot contas");
        return;
      }
      if (a.fase === "sem") return certo("Endereço próprio desligado");
      if (FALHAS.has(a.fase)) {
        erro(a.texto);
        if (a.fase === "portas_fechadas") mostrarPortas();
        nota("Depois de arrumar, rode o mesmo comando de novo.");
        process.exitCode = 1;
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  atencao("Ainda não ficou pronto. O Timobot continua conferindo: timobot dominio");
  process.exitCode = 1;
}

export async function dominio(argumentos) {
  const { lugares } = aqui();
  const [alvo] = argumentos.soltos;
  const { contas, temBanco } = lerCentral(lugares.pastaDados);
  if (!temBanco || !contas) throw new Recado("Crie a primeira conta antes de abrir o Timobot para fora:  timobot abrir");

  const db = abrirBancoCentral(lugares.pastaDados);
  try {
    if (!alvo) {
      const atual = enderecoGuardado(db) ?? process.env.TIMOBOT_ENDERECO;
      const a = andamentoGuardado(db);
      if (atual) certo(`Endereço: ${atual}`);
      if (a && a.fase !== "pronto" && a.fase !== "sem") {
        if (a.registros.length) mostrarRegistros(a);
        (FALHAS.has(a.fase) ? erro : andando)(a.texto);
      } else if (!atual) {
        nota("Sem endereço próprio. Para usar o seu:  timobot dominio bots.suaempresa.com.br");
      }
      return;
    }
    if (process.env.TIMOBOT_ENDERECO) throw new Recado("O endereço vem de TIMOBOT_ENDERECO, na configuração. Tire de lá para usar este comando.");
    if ((await esperarSaude(lugares.porta, { limiteMs: 3000 })) === null) throw new Recado("Ligue o Timobot primeiro:  timobot ligar");

    let pedido = null;
    if (alvo !== "desligar") {
      const modo = argumentos.tem("--tunel") ? "tunel" : "direto";
      let codigo = process.env.TIMOBOT_CODIGO_DO_TUNEL;
      if (modo === "tunel" && !codigo) {
        nota("No painel da Cloudflare: Zero Trust → Networks → Tunnels → Create a tunnel → Docker.");
        nota(`Em "Public hostnames", aponte o seu nome para http://localhost:${lugares.porta}.`);
        codigo = await perguntar("Cole o código do túnel:", { segredo: true });
      }
      pedido = { dominio: alvo, modo, codigo };
    }
    const id = pedirEndereco(db, path.join(lugares.pastaDados, "cofre.chave"), pedido);
    await acompanhar(db, id, Number(argumentos.valor("--esperar") ?? 30) * 60_000);
  } finally {
    db.close();
  }
}
