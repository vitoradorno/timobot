import { useEffect } from "react";
import { useConta } from "@/estado/conta";
import { resolverDestino, rotaDoDestino } from "@/estado/destino";
import { useLoja } from "@/estado/loja";
import { conversaDoEndereco, irPara, useRota } from "@/estado/rota";
import { aplicarTemaNoDocumento } from "@/estado/util";
import { AppDoEspaco } from "./AppDoEspaco";
import { Comeco } from "@/telas/comeco/Comeco";
import { Convite } from "@/telas/entrada/Convite";
import { CabecaDaEntrada, Entrada } from "@/telas/entrada/Entrada";
import { Entrar } from "@/telas/entrada/Entrar";
import { NovaSenha } from "@/telas/entrada/NovaSenha";
import { BotaoGrande, RostoDoTimo } from "@/telas/entrada/pecas";
import { SemServidor } from "@/telas/entrada/SemServidor";
import { AjudaGlobal } from "@/telas/ajuda/AjudaGlobal";
import "./App.css";

/** A ajuda fica por cima de todas as telas, com ou sem conta. */
export function App() {
  return (
    <>
      <Telas />
      <AjudaGlobal />
    </>
  );
}

/** Escolhe entre entrar, convite, nova senha, boas-vindas e o app de um espaço. Quem decide é `estado/destino.ts`. */
function Telas() {
  if (new URLSearchParams(location.search).get("exemplo") === "quebrou") {
    throw new Error("Erro de exemplo para testar a tela de recuperação.");
  }
  const fase = useConta((s) => s.fase);
  const inicio = useConta((s) => s.inicio);
  const aberto = useConta((s) => s.espacoAbertoId);
  const avulsa = useConta((s) => s.etapaAvulsa);
  const carregar = useConta((s) => s.carregar);
  const rota = useRota((s) => s.rota);
  useTema();

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const destino = inicio && resolverDestino(inicio, rota, conversaDoEndereco());
  const espacoCerto = destino?.tela === "espaco" && !avulsa ? destino.espacoId : null;
  const semAcesso = destino?.tela === "espaco" && destino.pedidoSemAcesso;

  useEffect(() => {
    if (!destino) return;
    if (semAcesso) useConta.setState({ aviso: "Aquele espaço não existe, ou você não faz parte dele." });
    // O endereço de agora, não o do desenho: o efeito de uma tela de dentro roda antes e pode ter navegado,
    // e devolver o endereço antigo faz os dois se desfazerem para sempre.
    const agora = resolverDestino(inicio!, useRota.getState().rota, conversaDoEndereco());
    irPara(rotaDoDestino(agora), { trocar: true });
    // Fora do efeito: abrir um espaço desmonta o anterior na hora, e o React não deixa fazer isso daqui de dentro.
    if (espacoCerto && espacoCerto !== aberto) queueMicrotask(() => useConta.getState().abrirEspaco(espacoCerto));
  });

  if (fase === "sem_conexao") return <SemServidor />;
  if (!destino) return <Carregando />;
  if (avulsa || destino.tela === "comeco") return <Comeco />;
  if (destino.tela === "espaco") return aberto === destino.espacoId ? <AppDoEspaco key={aberto} espacoId={aberto} /> : <Carregando />;
  return (
    <Entrada>
      {destino.tela === "entrar" && <Entrar />}
      {destino.tela === "convite" && <Convite key={destino.codigo} codigo={destino.codigo} />}
      {destino.tela === "redefinir" && <NovaSenha key={destino.codigo} codigo={destino.codigo} />}
      {destino.tela === "sem_espaco" && <SemEspaco />}
    </Entrada>
  );
}

function Carregando() {
  return (
    <div className="tb-carregando-inicial" role="status">
      <span className="tb-carregando-ponto" />
      <span className="sr-only">Abrindo o Timobot</span>
    </div>
  );
}

function SemEspaco() {
  const sair = useConta((s) => s.sair);
  return (
    <>
      <CabecaDaEntrada rosto={<RostoDoTimo humor="esperando" />} titulo="Você não está em nenhum espaço">
        Peça um convite para quem cuida deste Timobot.
      </CabecaDaEntrada>
      <BotaoGrande type="button" aoClicar={() => void sair()}>
        Sair
      </BotaoGrande>
    </>
  );
}

/** Antes de entrar vale o tema do sistema; depois, o que a pessoa escolheu. */
function useTema() {
  const tema = useLoja((s) => s.preferencias.tema);
  useEffect(() => {
    aplicarTemaNoDocumento(tema);
    if (tema !== "sistema") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const atualizar = () => aplicarTemaNoDocumento("sistema");
    mq.addEventListener("change", atualizar);
    return () => mq.removeEventListener("change", atualizar);
  }, [tema]);
}
