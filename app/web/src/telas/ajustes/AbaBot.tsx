import { useRef } from "react";
import { Upload } from "lucide-react";
import type { ModeloBot } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { SeletorDaIaDoEspaco } from "@/componentes/ia/SeletorDeIa";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Selecao } from "@/componentes/Selecao";
import { useLoja } from "@/estado/loja";
import { alcanca, usePapel } from "./papel";

export function AbaBot() {
  const preferencias = useLoja((s) => s.preferencias);
  const atualizarPreferencias = useLoja((s) => s.atualizarPreferencias);
  const notificar = useLoja((s) => s.notificar);
  const importarRef = useRef<HTMLInputElement>(null);

  const administra = alcanca(usePapel(), "admin");

  const aoImportarArquivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arq = e.target.files?.[0];
    e.target.value = "";
    if (!arq) return;
    try {
      const texto = await arq.text();
      const pacote = JSON.parse(texto) as ModeloBot;
      if (!pacote.nome) throw new Error("Arquivo inválido");
      useLoja.setState({ modalConfiguracoes: null, modeloParaImportar: pacote });
    } catch {
      notificar("Arquivo inválido", "Escolha um arquivo JSON exportado do Timobot.");
    }
  };

  return (
    <div className="tb-config__secoes">
      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Personalização</div>
        <Cartao dividido>
          <LinhaDeAjuste
            titulo="Fuso horário"
            controle={
              <Selecao
                valor={preferencias.fuso}
                aoMudar={(v) => void atualizarPreferencias({ fuso: v })}
                opcoes={[
                  { valor: "America/Sao_Paulo", rotulo: "America/Sao_Paulo (Brasília)" },
                  { valor: "America/Manaus", rotulo: "America/Manaus" },
                  { valor: "Europe/Lisbon", rotulo: "Europe/Lisbon" },
                  { valor: "America/New_York", rotulo: "America/New_York" },
                  { valor: "UTC", rotulo: "UTC" },
                ]}
              />
            }
          />
          <LinhaDeAjuste
            titulo="IA dos bots"
            descricao={administra ? "Vale para os novos e para quem está no automático" : "Quem administra o espaço escolhe"}
            controle={<SeletorDaIaDoEspaco desabilitado={!administra} />}
          />
          <LinhaDeAjuste
            titulo="Iniciativa do bot principal"
            descricao="Intervalo para o bot principal verificar pendências sozinho"
            controle={
              <Selecao
                valor={String(preferencias.iniciativaMinutos)}
                aoMudar={(v) => void atualizarPreferencias({ iniciativaMinutos: Number(v) })}
                opcoes={[
                  { valor: "0", rotulo: "Desligada" },
                  { valor: "30", rotulo: "A cada 30 min" },
                  { valor: "60", rotulo: "A cada 1 hora" },
                  { valor: "180", rotulo: "A cada 3 horas" },
                ]}
              />
            }
          />
        </Cartao>
      </div>

      <div className="tb-config__grupo">
        <div className="tb-config__rotulo">Pacotes de bots</div>
        <Cartao>
          <input ref={importarRef} type="file" accept=".json,application/json" hidden onChange={(e) => void aoImportarArquivo(e)} />
          <LinhaDeAjuste
            titulo="Importar bot de arquivo JSON"
            descricao="Abre a tela de revisão com memórias, habilidades e rotinas antes de criar"
            controle={
              <Botao variante="contorno" icone={<Upload size={14} />} onClick={() => importarRef.current?.click()}>
                Importar
              </Botao>
            }
          />
        </Cartao>
      </div>
    </div>
  );
}
