import { useState } from "react";
import type { Bot } from "@comum/tipos";
import { Modal } from "@/componentes/Modal";
import { Botao } from "@/componentes/Botao";
import { copiar } from "@/estado/copiar";
import { useLoja } from "@/estado/loja";
import { apiComputador } from "./api";
import { doBot } from "./nomes";
import { colarDigitando } from "./remota";
import "./Transferencia.css";

const avisar = (titulo: string, texto: string) => useLoja.getState().notificar(titulo, texto);

/** Traz para cá o que foi copiado dentro do computador do bot. */
export async function copiarDaTela(bot: Bot) {
  try {
    const texto = await apiComputador().copiarDaTela(bot.id);
    if (!texto) return avisar("Nada para copiar", `Copie algo no computador ${doBot(bot.nome)} primeiro.`);
    if (await copiar(texto)) avisar("Copiado", "O texto está pronto para colar aqui fora.");
    else avisar("Não copiou", "O navegador não deixou. Selecione na tela e use Ctrl+C.");
  } catch (erro) {
    avisar("Não copiou", erro instanceof Error ? erro.message : "Tente de novo.");
  }
}

/** Leva um texto para o computador do bot e cola onde o cursor está. */
export async function colarNaTela(botId: string, texto: string, comShift = false) {
  try {
    await apiComputador().colarNaTela(botId, texto);
    colarDigitando(botId, comShift);
  } catch (erro) {
    avisar("Não colou", erro instanceof Error ? erro.message : "Tente de novo.");
  }
}

/** Colar pelo menu: o navegador nem sempre deixa ler o que foi copiado, então a pessoa cola aqui e manda. */
export function DialogoColar({ bot, aoFechar }: { bot: Bot; aoFechar: () => void }) {
  const [texto, setTexto] = useState("");
  return (
    <Modal aberto aoMudarAberto={(a) => !a && aoFechar()} titulo="Colar na tela" largura={440}>
      <div className="tb-pc-colar">
        <p>O texto entra onde o cursor está, no computador {doBot(bot.nome)}.</p>
        <textarea data-foco autoFocus aria-label="Texto para colar" placeholder="Cole ou escreva aqui" rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="tb-pc-colar__acoes">
          <Botao variante="fantasma" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao
            variante="primario"
            disabled={!texto}
            onClick={() => {
              aoFechar();
              void colarNaTela(bot.id, texto);
            }}
          >
            Colar
          </Botao>
        </div>
      </div>
    </Modal>
  );
}
