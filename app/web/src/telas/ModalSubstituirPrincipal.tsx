import { AvatarBot } from "@/componentes/AvatarBot";
import { Cartao } from "@/componentes/Cartao";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";

export function ModalSubstituirPrincipal() {
  const aberto = useLoja((s) => s.modalSubstituirPrincipal);
  const bots = useLoja((s) => s.bots);
  const definirPrincipal = useLoja((s) => s.definirPrincipal);

  const candidatos = bots.filter((b) => !b.principal && !b.oculto);

  return (
    <Modal
      aberto={aberto}
      aoMudarAberto={(v) => useLoja.setState({ modalSubstituirPrincipal: v })}
      titulo="Substituir bot principal"
      descricao="Escolha qual bot assume o selo principal e coordena os demais."
      largura={420}
    >
      <Cartao dividido>
        {candidatos.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", color: "var(--texto-terciario)", fontSize: 13.5 }}>
            Crie outro bot antes de trocar o principal.
          </div>
        ) : (
          candidatos.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => void definirPrincipal(b.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                width: "100%",
                padding: "12px 14px",
                border: 0,
                background: "transparent",
                textAlign: "left",
              }}
            >
              <AvatarBot forma={b.forma} cor={b.cor} tamanho={34} humor="descanso" reage={false} />
              <div>
                <div style={{ fontWeight: 500, fontSize: 14 }}>{b.nome}</div>
                {b.resumo && (
                  <div style={{ fontSize: 12.5, color: "var(--texto-secundario)" }}>{b.resumo}</div>
                )}
              </div>
            </button>
          ))
        )}
      </Cartao>
    </Modal>
  );
}
