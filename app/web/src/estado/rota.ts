import { create } from "zustand";

/** Tudo que o endereço sabe dizer. O endereço manda na tela: voltar, avançar e colar um link funcionam. */
export type Rota =
  | { tela: "raiz" }
  | { tela: "entrar"; voltar: string | null }
  | { tela: "comecar" }
  | { tela: "convite"; codigo: string }
  | { tela: "redefinir"; codigo: string }
  /** `dentro`: o que está aberto na conversa (`m=`, `item=`, `pagina=`, `bot=`), já no formato do endereço */
  | { tela: "espaco"; espacoId: string; conversaId: string | null; dentro?: string };

const parte = (texto: string) => {
  try {
    return decodeURIComponent(texto);
  } catch {
    return "";
  }
};

/** Endereço que não existe cai na raiz, e a raiz sabe para onde ir. */
export function lerRota(caminho: string, busca = ""): Rota {
  const partes = caminho.split("/").filter(Boolean).map(parte);
  const [primeira, segunda, terceira, quarta] = partes;
  const params = new URLSearchParams(busca);
  if (primeira === "entrar") return { tela: "entrar", voltar: voltarSeguro(params.get("voltar")) };
  if (primeira === "comecar") return { tela: "comecar" };
  if (primeira === "convite" && segunda) return { tela: "convite", codigo: segunda };
  if (primeira === "redefinir" && segunda) return { tela: "redefinir", codigo: segunda };
  if (primeira === "e" && segunda) {
    if (PAGINAS.includes(terceira)) return { tela: "espaco", espacoId: segunda, conversaId: null, dentro: terceira };
    const dentro = dentroDaConversa(params);
    const conversaId = terceira === "c" && quarta ? quarta : params.get("conversa");
    return { tela: "espaco", espacoId: segunda, conversaId, ...(dentro && { dentro }) };
  }
  return { tela: "raiz" };
}

const DENTRO_DA_CONVERSA = ["m", "item", "pagina", "bot"];
/** Páginas que ocupam o lugar da conversa inteira: `/e/<espaço>/paravoce`. */
const PAGINAS = ["paravoce", "skills"];

/** Só os parâmetros conhecidos, sempre na mesma ordem, para dois endereços iguais compararem iguais. */
export function dentroDaConversa(params: URLSearchParams): string {
  const ficam = new URLSearchParams();
  for (const nome of DENTRO_DA_CONVERSA) {
    const valor = params.get(nome);
    if (valor) ficam.set(nome, valor);
  }
  return ficam.toString();
}

/** Só volta para dentro de um espaço: um link com `voltar=https://...` não leva a pessoa para outro site. */
export function voltarSeguro(endereco: string | null): string | null {
  if (!endereco || !endereco.startsWith("/e/")) return null;
  const [caminho, busca = ""] = endereco.split("?");
  const rota = lerRota(caminho, busca);
  return rota.tela === "espaco" ? enderecoDe(rota) : null;
}

export function enderecoDe(rota: Rota): string {
  switch (rota.tela) {
    case "raiz":
      return "/";
    case "entrar":
      return rota.voltar ? `/entrar?voltar=${encodeURIComponent(rota.voltar)}` : "/entrar";
    case "comecar":
      return "/comecar";
    case "convite":
    case "redefinir":
      return `/${rota.tela}/${encodeURIComponent(rota.codigo)}`;
    case "espaco": {
      const espaco = `/e/${encodeURIComponent(rota.espacoId)}`;
      if (rota.dentro && PAGINAS.includes(rota.dentro)) return `${espaco}/${rota.dentro}`;
      const caminho = rota.conversaId ? `${espaco}/c/${encodeURIComponent(rota.conversaId)}` : espaco;
      return rota.dentro ? `${caminho}?${rota.dentro}` : caminho;
    }
  }
}

/** O que vem depois do `?` e acompanha a janela inteira, não uma tela só. */
const PARAMETROS_DA_JANELA = ["solo", "exemplo"];

export function comParametrosDaJanela(endereco: string, busca: string): string {
  const atuais = new URLSearchParams(busca);
  const ficam = PARAMETROS_DA_JANELA.filter((p) => atuais.has(p)).map((p) => {
    const valor = atuais.get(p);
    return valor ? `${p}=${encodeURIComponent(valor)}` : p;
  });
  if (ficam.length === 0) return endereco;
  return `${endereco}${endereco.includes("?") ? "&" : "?"}${ficam.join("&")}`;
}

const daJanela = (): Rota => (typeof location === "undefined" ? { tela: "raiz" } : lerRota(location.pathname, location.search));

export const useRota = create<{ rota: Rota }>(() => ({ rota: daJanela() }));

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (!naAjuda()) useRota.setState({ rota: daJanela() });
  });
}

/** Com a ajuda por cima, o endereço é dela: a tela de baixo muda sem mexer nele. */
const naAjuda = () => typeof location !== "undefined" && /^\/ajuda(\/|$)/.test(location.pathname);

/** `trocar`: não deixa a tela atual no histórico, para o "voltar" não cair num lugar que já passou. */
export function irPara(rota: Rota, { trocar = false }: { trocar?: boolean } = {}) {
  if (naAjuda()) {
    if (enderecoDe(useRota.getState().rota) !== enderecoDe(rota)) useRota.setState({ rota });
    return;
  }
  if (enderecoDe(useRota.getState().rota) === enderecoDe(rota)) {
    // `/?conversa=x` e `/e/1?conversa=x` leem igual ao endereço novo, mas precisam virar ele.
    if (location.pathname !== enderecoDe(rota).split("?")[0]) escrever(rota, true);
    return;
  }
  escrever(rota, trocar);
  useRota.setState({ rota });
}

function escrever(rota: Rota, trocar: boolean) {
  const endereco = comParametrosDaJanela(enderecoDe(rota), location.search);
  if (trocar) history.replaceState(null, "", endereco);
  else history.pushState(null, "", endereco);
}

/** Link de uma conversa deste espaço, para copiar ou abrir noutra janela. */
export function enderecoDaConversa(conversaId: string, { solo = false }: { solo?: boolean } = {}): string {
  const espacoId = espacoDaBase;
  const endereco = espacoId ? enderecoDe({ tela: "espaco", espacoId, conversaId }) : `/?conversa=${encodeURIComponent(conversaId)}`;
  return solo ? `${endereco}${endereco.includes("?") ? "&" : "?"}solo` : endereco;
}

/**
 * O terminal de quem instala mostra `/#codigo=...`. Sai do endereço na hora, para não ficar no histórico do
 * navegador, e só existe enquanto a página está aberta.
 */
export const codigoDoTerminal = typeof location === "undefined" ? "" : lerCodigoDoTerminal(location.hash);
if (codigoDoTerminal) history.replaceState(null, "", location.pathname + location.search);

export function lerCodigoDoTerminal(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/, "")).get("codigo") ?? "";
}

let espacoDaBase: string | null = null;

/** Começo de todo endereço do espaço aberto: `/e/<id>`. Sem espaço aberto, vazio. */
export function base(): string {
  return espacoDaBase ? baseDoEspaco(espacoDaBase) : "";
}

export const baseDoEspaco = (espacoId: string) => `/e/${encodeURIComponent(espacoId)}`;

/** Só `estado/conta.ts` chama: trocar a base sem desmontar o app mostraria um espaço dentro do outro. */
export function definirBase(espacoId: string | null) {
  espacoDaBase = espacoId;
}

/** Conversa pedida pelo endereço, para o app abrir nela. */
export function conversaDoEndereco(): string | null {
  const { rota } = useRota.getState();
  if (rota.tela === "espaco") return rota.conversaId;
  return typeof location === "undefined" ? null : new URLSearchParams(location.search).get("conversa");
}
