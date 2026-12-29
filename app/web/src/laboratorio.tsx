import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import { Avatar } from "./avatar/Avatar";
import type { Humor } from "./avatar/boneco";
import { CORES, FORMAS, NOME_DA_FORMA, type FormaId } from "./avatar/formas";

const HUMORES: Array<[Humor, string]> = [
  ["descanso", "Descanso"],
  ["atento", "Atento"],
  ["preparando", "Preparando"],
  ["trabalhando", "Trabalhando"],
  ["esperando", "Esperando você"],
  ["feliz", "Feliz"],
  ["triste", "Deu errado"],
  ["falando", "Falando"],
  ["ouvindo", "Ouvindo"],
];

function Laboratorio() {
  const [cor, setCor] = useState("preto");
  const [forma, setForma] = useState<FormaId>("bolinha");
  const [humor, setHumor] = useState<Humor>("atento");
  return (
    <main style={{ font: "15px 'Geist Variable', sans-serif", padding: 32, maxWidth: 1100, margin: "0 auto", color: "#111" }}>
      <h1 style={{ fontSize: 24, fontWeight: 600 }}>Laboratório de personagens</h1>
      <div style={{ display: "flex", gap: 40, alignItems: "center", margin: "24px 0" }}>
        <Avatar forma={forma} cor={cor} humor={humor} tamanho={220} />
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {CORES.map((c) => (
              <button key={c.id} title={c.nome} onClick={() => setCor(c.id)} style={{ width: 30, height: 30, borderRadius: 15, border: cor === c.id ? "3px solid #bbb" : "3px solid transparent", background: c.hex, backgroundClip: "padding-box" }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {HUMORES.map(([h, nome]) => (
              <button key={h} onClick={() => setHumor(h)} style={{ padding: "6px 12px", borderRadius: 16, border: 0, background: h === humor ? "#111" : "#eee", color: h === humor ? "#fff" : "#111", font: "inherit" }}>{nome}</button>
            ))}
          </div>
        </div>
      </div>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 20 }} id="formas">
        {FORMAS.map((f) => (
          <button key={f} onClick={() => setForma(f)} style={{ border: 0, background: "none", font: "inherit", display: "grid", justifyItems: "center", gap: 8 }}>
            <Avatar forma={f} cor={cor === "preto" ? "verde" : cor} humor={humor} tamanho={104} anel={f === forma ? "forte" : "nenhum"} />
            {NOME_DA_FORMA[f]}
          </button>
        ))}
      </section>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(9, 1fr)", gap: 16, marginTop: 40 }} id="humores">
        {HUMORES.map(([h, nome], i) => (
          <div key={h} style={{ display: "grid", justifyItems: "center", gap: 8, fontSize: 12, textAlign: "center" }}>
            <Avatar forma={FORMAS[(i * 5) % FORMAS.length]} cor={CORES[(i * 3) % CORES.length].id} humor={h} tamanho={84} />
            {nome}
          </div>
        ))}
      </section>
    </main>
  );
}

createRoot(document.getElementById("raiz")!).render(<Laboratorio />);
