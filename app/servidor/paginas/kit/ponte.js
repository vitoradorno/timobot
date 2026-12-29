// Ponte da página isolada do Timobot: dados persistidos, localStorage real, tema, pedidos ao bot e erros.
(() => {
  // Barreira extra contra saídas fora do HTTP em navegadores sem Connection-Allowlist.
  for (const nome of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) {
    try {
      Object.defineProperty(window, nome, { value: undefined, writable: false, configurable: false });
    } catch {}
  }

  const inicial = window.__TIMOBOT_INICIAL__ || {};
  const cache = new Map();
  const ouvintes = new Map();
  const pendentes = new Map();
  let seq = 1;

  if (inicial.tema === "escuro" || inicial.tema === "claro") {
    document.documentElement.dataset.tema = inicial.tema;
  }

  // `salvo` é o que o app confirmou; `vez` conta as mudanças de cada chave, para uma recusa não desfazer uma mais nova.
  const salvo = new Map();
  const vez = new Map();
  const copiar = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function aplicar(k, v) {
    vez.set(k, (vez.get(k) || 0) + 1);
    if (v === undefined) cache.delete(k);
    else cache.set(k, v);
  }

  function confirmar(k, v) {
    if (v === undefined) salvo.delete(k);
    else salvo.set(k, v);
  }

  if (inicial.dados && typeof inicial.dados === "object") {
    for (const [k, v] of Object.entries(inicial.dados)) {
      cache.set(k, v);
      salvo.set(k, copiar(v));
    }
  }

  const temPai = () => {
    if (inicial.solta) return false;
    try {
      return Boolean(window.parent && window.parent !== window);
    } catch {
      return false;
    }
  };

  function avisarOuvintes(chave, valor) {
    const especificos = ouvintes.get(chave);
    if (especificos) {
      for (const fn of especificos) {
        try { fn(valor, chave); } catch {}
      }
    }
    const globais = ouvintes.get("*");
    if (globais) {
      for (const fn of globais) {
        try { fn(valor, chave); } catch {}
      }
    }
  }

  function enviarAoPai(msg) {
    if (!temPai()) return false;
    try {
      window.parent.postMessage(msg, "*");
      return true;
    } catch {
      return false;
    }
  }

  function pedirAoPai(tipo, carga) {
    if (!temPai()) {
      return Promise.resolve(undefined);
    }
    const idReq = `req_${seq++}_${Date.now().toString(36)}`;
    return new Promise((resolve, reject) => {
      const prazo = setTimeout(() => {
        pendentes.delete(idReq);
        reject(new Error("O aplicativo não respondeu a tempo."));
      }, 10000);
      pendentes.set(idReq, { resolve, reject, prazo });
      enviarAoPai({ tipo, idReq, ...carga });
    });
  }

  // localStorage real: sincronizado com dados_paginas sob o prefixo "__ls:".
  const LS_PREFIXO = "__ls:";
  const lsMapa = new Map();
  for (const [k, v] of cache.entries()) {
    if (k.startsWith(LS_PREFIXO) && typeof v === "string") {
      lsMapa.set(k.slice(LS_PREFIXO.length), v);
    }
  }

  const ssMapa = new Map();
  const lsPend = new Map();
  let lsTimer = null;

  function descarregarLs() {
    lsTimer = null;
    for (const [chave, valor] of lsPend.entries()) {
      const chaveReal = LS_PREFIXO + chave;
      if (valor === null) {
        cache.delete(chaveReal);
        void pedirAoPai("timobot:dados:remover", { chave: chaveReal }).catch(() => {});
      } else {
        cache.set(chaveReal, valor);
        void pedirAoPai("timobot:dados:guardar", { chave: chaveReal, valor }).catch(() => {});
      }
    }
    lsPend.clear();
  }

  function agendarLs(chave, valor) {
    lsPend.set(chave, valor);
    if (lsTimer === null) {
      lsTimer = setTimeout(descarregarLs, 180);
    }
  }

  function montarStorage(mapa, persistir) {
    return {
      getItem(k) {
        const key = String(k);
        return mapa.has(key) ? mapa.get(key) : null;
      },
      setItem(k, v) {
        const key = String(k);
        const val = String(v);
        mapa.set(key, val);
        if (persistir) agendarLs(key, val);
      },
      removeItem(k) {
        const key = String(k);
        mapa.delete(key);
        if (persistir) agendarLs(key, null);
      },
      clear() {
        const chaves = [...mapa.keys()];
        mapa.clear();
        if (persistir) {
          for (const key of chaves) agendarLs(key, null);
        }
      },
      key(i) {
        return [...mapa.keys()][i] ?? null;
      },
      get length() {
        return mapa.size;
      },
    };
  }

  for (const [nome, mapa, persistir] of [["localStorage", lsMapa, true], ["sessionStorage", ssMapa, false]]) {
    try {
      window[nome];
      continue;
    } catch {}
    Object.defineProperty(window, nome, {
      configurable: true,
      value: montarStorage(mapa, persistir),
    });
  }

  window.addEventListener("pagehide", () => {
    if (lsPend.size > 0) descarregarLs();
  });

  // Recebe mensagens do app (só aceita de window.parent).
  window.addEventListener("message", (ev) => {
    if (!temPai() || ev.source !== window.parent) return;
    const msg = ev.data;
    if (!msg || typeof msg !== "object" || typeof msg.tipo !== "string") return;

    if (msg.tipo === "timobot:tema" && (msg.tema === "claro" || msg.tema === "escuro")) {
      document.documentElement.dataset.tema = msg.tema;
      return;
    }

    if (msg.tipo === "timobot:iniciar") {
      if (msg.tema === "claro" || msg.tema === "escuro") {
        document.documentElement.dataset.tema = msg.tema;
      }
      if (msg.dados && typeof msg.dados === "object") {
        for (const [k, v] of Object.entries(msg.dados)) {
          const mudou = JSON.stringify(cache.get(k)) !== JSON.stringify(v);
          aplicar(k, v);
          confirmar(k, copiar(v));
          if (k.startsWith(LS_PREFIXO) && typeof v === "string") {
            lsMapa.set(k.slice(LS_PREFIXO.length), v);
          }
          if (mudou && !k.startsWith(LS_PREFIXO)) {
            avisarOuvintes(k, v);
          }
        }
      }
      return;
    }

    if (msg.tipo === "timobot:dados:mudou" && typeof msg.chave === "string") {
      const k = msg.chave;
      if (msg.removida) {
        aplicar(k, undefined);
        confirmar(k, undefined);
        if (k.startsWith(LS_PREFIXO)) lsMapa.delete(k.slice(LS_PREFIXO.length));
        else avisarOuvintes(k, undefined);
      } else {
        aplicar(k, msg.valor);
        confirmar(k, copiar(msg.valor));
        if (k.startsWith(LS_PREFIXO) && typeof msg.valor === "string") {
          lsMapa.set(k.slice(LS_PREFIXO.length), msg.valor);
        } else {
          avisarOuvintes(k, msg.valor);
        }
      }
      return;
    }

    if (msg.tipo === "timobot:resposta" && typeof msg.idReq === "string") {
      const pend = pendentes.get(msg.idReq);
      if (!pend) return;
      clearTimeout(pend.prazo);
      pendentes.delete(msg.idReq);
      if (msg.erro) pend.reject(new Error(String(msg.erro)));
      else pend.resolve(msg.valor);
    }
  });

  // Captura erros de JavaScript para o visor mostrar "Pedir para consertar".
  let errosEnviados = 0;
  function reportarErro(mensagem, linha, coluna, pilha) {
    if (errosEnviados >= 5) return;
    errosEnviados += 1;
    enviarAoPai({
      tipo: "timobot:erro",
      mensagem: String(mensagem || "Erro ao executar a página.").slice(0, 600),
      linha: typeof linha === "number" ? linha : null,
      coluna: typeof coluna === "number" ? coluna : null,
      pilha: typeof pilha === "string" ? pilha.slice(0, 1400) : null,
    });
  }

  window.addEventListener("error", (ev) => {
    const err = ev.error;
    const msg = String(ev.message || (err && err.message) || "Erro de script na página.");
    // Aviso benigno do navegador quando o quadro muda de largura com ResizeObserver.
    if (msg.includes("ResizeObserver loop")) return;
    reportarErro(
      msg,
      ev.lineno,
      ev.colno,
      err && err.stack ? String(err.stack) : null,
    );
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const msg = r instanceof Error ? r.message : typeof r === "string" ? r : "Promessa rejeitada sem tratamento.";
    reportarErro(msg, null, null, r instanceof Error ? r.stack : null);
  });

  // A tela muda na hora; se o app recusar, volta ao que estava salvo.
  async function escrever(k, valor, tipo, carga) {
    const enviado = copiar(valor);
    aplicar(k, valor);
    avisarOuvintes(k, valor);
    const minha = vez.get(k);
    try {
      await pedirAoPai(tipo, carga);
      confirmar(k, enviado);
    } catch (erro) {
      if (vez.get(k) === minha) {
        const antes = copiar(salvo.get(k));
        aplicar(k, antes);
        avisarOuvintes(k, antes);
      }
      throw erro;
    }
  }

  // API pública window.timobot
  const dadosApi = {
    async ler(chave) {
      if (chave === undefined || chave === null) {
        const tudo = {};
        for (const [k, v] of cache.entries()) {
          if (!k.startsWith(LS_PREFIXO)) tudo[k] = v;
        }
        return tudo;
      }
      const k = String(chave);
      if (cache.has(k)) return cache.get(k);
      if (!temPai()) return undefined;
      try {
        const valor = await pedirAoPai("timobot:dados:ler", { chave: k });
        if (valor !== undefined) {
          cache.set(k, valor);
          salvo.set(k, copiar(valor));
        }
        return valor;
      } catch {
        return undefined;
      }
    },
    async guardar(chave, valor) {
      const k = String(chave || "").trim();
      if (!k) throw new Error("Informe uma chave para guardar.");
      if (valor === undefined) return dadosApi.remover(k);
      await escrever(k, valor, "timobot:dados:guardar", { chave: k, valor });
    },
    async remover(chave) {
      const k = String(chave || "").trim();
      if (!k) return;
      await escrever(k, undefined, "timobot:dados:remover", { chave: k });
    },
    ouvir(chave, fn) {
      if (typeof fn !== "function") return () => {};
      const k = String(chave || "*");
      let conj = ouvintes.get(k);
      if (!conj) {
        conj = new Set();
        ouvintes.set(k, conj);
      }
      conj.add(fn);
      return () => {
        conj.delete(fn);
        if (conj.size === 0) ouvintes.delete(k);
      };
    },
  };

  window.timobot = Object.assign(window.timobot || {}, {
    dados: dadosApi,
    pedir(texto) {
      const limpo = String(texto ?? "").trim().slice(0, 4000);
      if (!limpo) return;
      enviarAoPai({ tipo: "timobot:pedir", texto: limpo });
    },
  });

  enviarAoPai({ tipo: "timobot:pronto" });
})();
