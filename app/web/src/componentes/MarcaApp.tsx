import { useEffect, useState, type CSSProperties } from "react";
import type { Conector } from "@comum/tipos";
import "./MarcaApp.css";

type Desenhos = typeof import("./marcas").MARCAS;
let desenhos: Desenhos | undefined;

/** Marcas sem desenho de uso livre: aparece a inicial na cor da empresa. */
const COR_DA_INICIAL: Record<string, string> = {
  adobe: "#e1251b",
  ahrefs: "#e8590c",
  canva: "#0097a7",
  composio: "#1f2328",
  mlabs: "#2f6fed",
  slack: "#611f69",
};

/** Marcas pretas ficam em branco sobre fundo escuro, como nos próprios aplicativos delas. */
const NEGATIVAS = new Set(["github", "elevenlabs", "vercel", "composio"]);

interface Props {
  conector: Pick<Conector, "nome" | "marca">;
  tamanho?: number;
}

export function MarcaApp({ conector, tamanho = 40 }: Props) {
  const marca = conector.marca ?? "";
  const [marcas, definirMarcas] = useState(desenhos);
  useEffect(() => {
    if (!marcas) void import("./marcas").then(({ MARCAS }) => {
      desenhos = MARCAS;
      definirMarcas(MARCAS);
    }).catch(() => undefined);
  }, [marcas]);
  const desenho = marcas?.[marca];
  const negativa = NEGATIVAS.has(marca) || desenho?.cor === "#000000";
  const estilo = {
    "--tam": `${tamanho}px`,
    "--cor": desenho?.cor ?? COR_DA_INICIAL[marca] ?? "#636363",
  } as CSSProperties;

  return (
    <span className={["tb-marca", negativa ? "tb-marca--negativa" : ""].filter(Boolean).join(" ")} style={estilo} aria-hidden="true">
      {marca === "microsoft" ? (
        <svg viewBox="0 0 24 24">
          <path fill="#f25022" d="M2 2h9.5v9.5H2z" />
          <path fill="#7fba00" d="M12.5 2H22v9.5h-9.5z" />
          <path fill="#00a4ef" d="M2 12.5h9.5V22H2z" />
          <path fill="#ffb900" d="M12.5 12.5H22V22h-9.5z" />
        </svg>
      ) : desenho ? (
        <svg viewBox="0 0 24 24">
          <path fill="currentColor" d={desenho.caminho} />
        </svg>
      ) : (
        <span className="tb-marca__inicial">{conector.nome.trim().charAt(0).toUpperCase() || "?"}</span>
      )}
    </span>
  );
}
