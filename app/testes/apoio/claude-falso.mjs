// Faz o papel do Claude Code nos testes: as mesmas linhas JSON na entrada e na saída, sem IA e sem gastar cota.
// A mensagem é o roteiro:
//   "falar sem parar"   fala até ser interrompido e, como o de verdade, ainda solta um resto antes de encerrar a vez
//   "não obedecer"      fala até ser interrompido e ignora a interrupção
//   qualquer outra      responde "Li: <mensagem>"
import fs from "node:fs";
import readline from "node:readline";

const args = process.argv.slice(2);
const retomou = args.includes("--resume");
const sessao = args[args.indexOf(retomou ? "--resume" : "--session-id") + 1];
fs.appendFileSync(process.env.REGISTRO_DO_FALSO, `${retomou ? "retomou" : "abriu"} ${sessao}\n`);

const emitir = (linha) => process.stdout.write(`${JSON.stringify({ session_id: sessao, ...linha })}\n`);
const dizer = (text) =>
  emitir({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
const encerrar = (interrompida) => {
  emitir({ type: "stream_event", event: { type: "content_block_stop" } });
  emitir({ type: "result", is_error: interrompida, result: interrompida ? "Interrompida" : "", total_cost_usd: 0 });
};

const fila = [];
let falando = null;
let obedece = true;

function atender() {
  while (falando === null && fila.length > 0) {
    const texto = fila.shift();
    emitir({ type: "system", subtype: "init" });
    if (texto === "falar sem parar" || texto === "não obedecer") {
      obedece = texto !== "não obedecer";
      falando = setInterval(() => dizer("resto "), 20);
    } else {
      dizer(`Li: ${texto}`);
      encerrar(false);
    }
  }
}

readline.createInterface({ input: process.stdin }).on("line", (linha) => {
  const recebido = JSON.parse(linha);
  if (recebido.type === "user") {
    if (recebido.uuid && falando) {
      const texto = recebido.message.content[0].text.split("</contexto>").at(-1).trim();
      if (texto === "cair") process.exit(1);
      clearInterval(falando);
      falando = null;
      emitir({ type: "result", queued_turn_count: 0, usage: { input_tokens: 3 }, total_cost_usd: 1 });
      if (texto === "sem eco") return;
      setTimeout(() => {
        if (args.includes("--replay-user-messages")) emitir(recebido);
        dizer(texto + " blocos=" + recebido.message.content.length);
        emitir({ type: "result", usage: { input_tokens: 5 }, total_cost_usd: 3 });
      }, 60);
      return;
    }
    fila.push(recebido.message.content[0].text.split("</contexto>").at(-1).trim());
    atender();
  } else if (recebido.request?.subtype === "interrupt" && falando && obedece) {
    setTimeout(() => {
      clearInterval(falando);
      falando = null;
      encerrar(true);
      atender();
    }, 200);
  }
});
