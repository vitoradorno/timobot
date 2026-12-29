/** O que dá para fazer com uma conversa, igual na aba, na folha do celular e nas arquivadas. */
import { useEffect, useRef, useState } from "react";
import { AppWindow, Archive, ArchiveRestore, BellDot, BellOff, Copy, Pencil, Pin, PinOff, Trash2, X } from "lucide-react";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import type { ItemMenu } from "@/componentes/Menu";
import { useLoja } from "@/estado/loja";
import { enderecoDaConversa } from "@/estado/rota";
import { principalDoBot, virtual } from "./Abas.logica";

export function useMenuDaConversa(aoRenomear: (id: string) => void) {
  const [apagando, setApagando] = useState<{ id: string; titulo: string } | null>(null);
  const conversas = useLoja((s) => s.conversas);
  const bots = useLoja((s) => s.bots);

  const itens = (id: string): ItemMenu[] => {
    const loja = useLoja.getState();
    if (virtual(id)) {
      return [{ rotulo: "Descartar rascunho", icone: <X size={14} />, aoClicar: () => loja.descartarRascunho(id) }];
    }
    const extra = conversas.find((c) => c.id === id);
    const bot = bots.find((b) => b.id === id);
    const naoLidas = extra ? extra.naoLidas : bot ? principalDoBot(bot).naoLidas : 0;
    const comuns: ItemMenu[] = [
      naoLidas > 0
        ? { rotulo: "Marcar como lida", icone: <BellOff size={14} />, aoClicar: () => void loja.marcarLida(id) }
        : { rotulo: "Marcar como não lida", icone: <BellDot size={14} />, aoClicar: () => void loja.marcarNaoLida(id) },
      {
        rotulo: "Nova janela",
        icone: <AppWindow size={14} />,
        aoClicar: () => void window.open(enderecoDaConversa(id, { solo: true }), `timobot-${id}`, "popup,width=920,height=760"),
      },
    ];
    // A principal não é renomeada, arquivada nem apagada: nela fica o que o app já oferecia.
    if (!extra) {
      return [
        ...comuns,
        {
          rotulo: "Copiar ID da conversa",
          icone: <Copy size={14} />,
          aoClicar: () => {
            void navigator.clipboard?.writeText(id);
            loja.notificar("ID copiado", id);
          },
        },
      ];
    }
    return [
      { rotulo: "Renomear", icone: <Pencil size={14} />, aoClicar: () => aoRenomear(id) },
      extra.fixada
        ? { rotulo: "Desafixar", icone: <PinOff size={14} />, aoClicar: () => void loja.alterarConversa(id, { fixada: false }) }
        : { rotulo: "Fixar", icone: <Pin size={14} />, aoClicar: () => void loja.alterarConversa(id, { fixada: true }) },
      ...comuns,
      { tipo: "divisor" },
      extra.arquivadaEm
        ? { rotulo: "Trazer de volta", icone: <ArchiveRestore size={14} />, aoClicar: () => void loja.alterarConversa(id, { arquivada: false }) }
        : { rotulo: "Arquivar", icone: <Archive size={14} />, aoClicar: () => void loja.alterarConversa(id, { arquivada: true }) },
      { rotulo: "Apagar", icone: <Trash2 size={14} />, perigo: true, aoClicar: () => setApagando({ id, titulo: extra.titulo }) },
    ];
  };

  const dialogos = apagando && (
    <DialogoConfirmar
      titulo="Apagar a conversa?"
      texto={`“${apagando.titulo}” e as mensagens dela somem para sempre.`}
      acao="Apagar"
      perigo
      aoConfirmar={() => void useLoja.getState().apagarConversa(apagando.id)}
      aoFechar={() => setApagando(null)}
    />
  );

  return { itens, dialogos };
}

/** O nome editado no lugar do título. Enter ou sair guarda, Esc desiste. */
export function CampoDeNome({ id, titulo, aoFechar }: { id: string; titulo: string; aoFechar: (voltarOFoco: boolean) => void }) {
  const [valor, setValor] = useState(titulo);
  const campo = useRef<HTMLInputElement>(null);
  const feito = useRef(false);
  const pronto = useRef(false);

  useEffect(() => {
    // Depois de o menu que chamou fechar e devolver o foco dele.
    const t = window.setTimeout(() => {
      pronto.current = true;
      // Seleção de trás para a frente: num título comprido fica à vista o começo.
      campo.current?.focus();
      campo.current?.setSelectionRange(0, campo.current.value.length, "backward");
    }, 40);
    return () => window.clearTimeout(t);
  }, []);

  const terminar = (guardar: boolean, voltarOFoco: boolean) => {
    if (feito.current) return;
    feito.current = true;
    const nome = valor.trim();
    if (guardar && nome && nome !== titulo) void useLoja.getState().alterarConversa(id, { titulo: nome });
    aoFechar(voltarOFoco);
  };

  // Numa folha ou numa janela, o Esc desiste do nome e não pode fechar a lista junto: pega antes delas.
  const desistir = useRef(() => {});
  desistir.current = () => terminar(false, true);
  useEffect(() => {
    const aoEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target !== campo.current) return;
      e.preventDefault();
      e.stopPropagation();
      desistir.current();
    };
    window.addEventListener("keydown", aoEsc, true);
    return () => window.removeEventListener("keydown", aoEsc, true);
  }, []);

  return (
    <input
      ref={campo}
      className="tb-nome-conversa"
      aria-label="Nome da conversa"
      maxLength={120}
      value={valor}
      onChange={(e) => setValor(e.target.value)}
      onBlur={() => pronto.current && terminar(true, false)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          terminar(true, true);
        }
      }}
    />
  );
}
