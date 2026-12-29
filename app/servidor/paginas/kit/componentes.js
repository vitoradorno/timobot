// Interações automáticas do Kit de Página do Timobot: tabelas, abas, quadro de colunas e lista de tarefas.
(() => {
  function valorComparavel(texto) {
    const limpo = String(texto || "").trim();
    const numStr = limpo
      .replace(/^R\$\s*|^US\$\s*|^\$\s*/i, "")
      .replace(/%$/, "")
      .replace(/\.(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
    if (numStr && /^-?\d+(\.\d+)?$/.test(numStr)) return Number(numStr);
    return limpo.toLowerCase();
  }

  /** Coluna só de números ou dinheiro: alinha à direita e nunca quebra "R$ 1.200" em duas linhas. */
  function marcarColunasDeNumero(tabela, tbody) {
    const linhas = [...tbody.rows].filter((linha) => ![...linha.cells].some((c) => c.colSpan > 1));
    const colunas = linhas.reduce((maior, linha) => Math.max(maior, linha.cells.length), 0);
    for (let col = 0; col < colunas; col += 1) {
      const celulas = linhas.map((linha) => linha.cells[col]).filter((c) => c && !/^[\s–-]*$/.test(c.textContent));
      if (!celulas.length || !celulas.every((c) => typeof valorComparavel(c.textContent) === "number")) continue;
      for (const linha of [...(tabela.tHead?.rows ?? []), ...linhas]) linha.cells[col]?.classList.add("num");
    }
  }

  function hidratarTabelas(raiz) {
    for (const tabela of raiz.querySelectorAll("table.tabela, table[data-ordenar], table[data-filtrar]")) {
      if (tabela.dataset.tbTabelaPronta === "1") continue;
      tabela.dataset.tbTabelaPronta = "1";

      const ordenavel = tabela.hasAttribute("data-ordenar");
      const filtravel = tabela.hasAttribute("data-filtrar");
      const tbody = tabela.tBodies[0];
      if (!tbody) continue;
      marcarColunasDeNumero(tabela, tbody);

      if (ordenavel && tabela.tHead) {
        const ths = [...tabela.tHead.querySelectorAll("th")];
        ths.forEach((th, col) => {
          if (th.dataset.semOrdem === "1") return;
          th.setAttribute("data-ordenable", "1");
          th.setAttribute("tabindex", "0");
          const seta = document.createElement("span");
          seta.className = "seta-ord";
          seta.textContent = "↕";
          th.appendChild(seta);

          const ordenar = () => {
            const atual = th.getAttribute("aria-sort");
            const prox = atual === "ascending" ? "descending" : "ascending";
            for (const outro of ths) {
              outro.removeAttribute("aria-sort");
              const s = outro.querySelector(".seta-ord");
              if (s) s.textContent = "↕";
            }
            th.setAttribute("aria-sort", prox);
            seta.textContent = prox === "ascending" ? "↑" : "↓";

            const linhas = [...tbody.rows];
            linhas.sort((a, b) => {
              const va = valorComparavel(a.cells[col]?.textContent ?? "");
              const vb = valorComparavel(b.cells[col]?.textContent ?? "");
              const cmp =
                typeof va === "number" && typeof vb === "number"
                  ? va - vb
                  : String(va).localeCompare(String(vb), "pt-BR", { numeric: true });
              return prox === "ascending" ? cmp : -cmp;
            });
            for (const tr of linhas) tbody.appendChild(tr);
          };

          th.addEventListener("click", ordenar);
          th.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              ordenar();
            }
          });
        });
      }

      if (filtravel) {
        const wrap = tabela.closest(".tabela-wrap") || tabela;
        const barra = document.createElement("div");
        barra.className = "tabela-barra";
        const campo = document.createElement("input");
        campo.type = "search";
        campo.className = "busca-tabela";
        campo.placeholder = tabela.getAttribute("data-filtrar") || "Filtrar linhas";
        campo.setAttribute("aria-label", campo.placeholder);
        const cont = document.createElement("span");
        cont.className = "tabela-contagem";

        const atualizar = () => {
          const q = campo.value.trim().toLowerCase();
          let visiveis = 0;
          const total = tbody.rows.length;
          for (const tr of tbody.rows) {
            const ok = !q || (tr.textContent || "").toLowerCase().includes(q);
            tr.hidden = !ok;
            if (ok) visiveis += 1;
          }
          cont.textContent = q ? `${visiveis} de ${total}` : `${total} ${total === 1 ? "linha" : "linhas"}`;
        };
        campo.addEventListener("input", atualizar);
        barra.append(campo, cont);
        wrap.parentElement?.insertBefore(barra, wrap);
        atualizar();
      }
    }
  }

  function hidratarAbas(raiz) {
    for (const bloco of raiz.querySelectorAll("[data-abas], .abas")) {
      if (bloco.dataset.tbAbasProntas === "1") continue;
      const lista = bloco.querySelector(".aba-lista");
      const botoes = [...bloco.querySelectorAll(".aba[data-aba]")];
      const paineis = [...bloco.querySelectorAll(".aba-painel[data-painel]")];
      if (!lista || botoes.length === 0) continue;
      bloco.dataset.tbAbasProntas = "1";
      lista.setAttribute("role", "tablist");

      const ativar = (alvo, focar = false) => {
        for (const b of botoes) {
          const sel = b.dataset.aba === alvo;
          b.setAttribute("role", "tab");
          b.setAttribute("aria-selected", sel ? "true" : "false");
          b.setAttribute("tabindex", sel ? "0" : "-1");
          b.classList.toggle("ativa", sel);
          if (sel && focar) b.focus();
        }
        for (const p of paineis) {
          p.setAttribute("role", "tabpanel");
          p.hidden = p.dataset.painel !== alvo;
        }
        window.timobot?.hidratarGraficos?.(bloco);
      };

      const inicial = botoes.find((b) => b.classList.contains("ativa") || b.getAttribute("aria-selected") === "true") || botoes[0];
      ativar(inicial.dataset.aba, false);

      botoes.forEach((b, i) => {
        b.addEventListener("click", () => ativar(b.dataset.aba, false));
        b.addEventListener("keydown", (e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); ativar(botoes[(i + 1) % botoes.length].dataset.aba, true); }
          if (e.key === "ArrowLeft") { e.preventDefault(); ativar(botoes[(i - 1 + botoes.length) % botoes.length].dataset.aba, true); }
        });
      });
    }
  }

  function hidratarQuadros(raiz) {
    for (const quadro of raiz.querySelectorAll(".quadro, [data-quadro]")) {
      if (quadro.dataset.tbQuadroPronto === "1") continue;
      const colunas = [...quadro.querySelectorAll(".coluna")];
      if (colunas.length === 0) continue;
      quadro.dataset.tbQuadroPronto = "1";

      const chave = quadro.getAttribute("data-quadro")?.trim() || "";
      let arrastado = null;

      const atualizarContadores = () => {
        colunas.forEach((col, idxCol) => {
          const badge = col.querySelector(".coluna-contagem");
          const lista = col.querySelector(".coluna-lista") || col;
          const cards = [...lista.querySelectorAll(".item-quadro")];
          if (badge) badge.textContent = String(cards.length);
          for (const card of cards) {
            const btnEsq = card.querySelector("[data-mover='-1']");
            const btnDir = card.querySelector("[data-mover='1']");
            if (btnEsq) btnEsq.disabled = idxCol === 0;
            if (btnDir) btnDir.disabled = idxCol === colunas.length - 1;
          }
        });
      };

      const salvarEstado = () => {
        atualizarContadores();
        if (!chave || !window.timobot?.dados) return;
        const mapa = {};
        for (const col of colunas) {
          const idCol = col.dataset.coluna || "";
          const lista = col.querySelector(".coluna-lista") || col;
          for (const card of lista.querySelectorAll(".item-quadro[data-id]")) {
            mapa[card.dataset.id] = idCol;
          }
        }
        void window.timobot.dados.guardar(chave, mapa).catch(() => {});
      };

      const aplicarMapa = (mapa) => {
        if (!mapa || typeof mapa !== "object") return;
        for (const [idCard, idCol] of Object.entries(mapa)) {
          const card = quadro.querySelector(`.item-quadro[data-id="${CSS.escape(idCard)}"]`);
          const col = colunas.find((c) => c.dataset.coluna === idCol);
          if (card && col) (col.querySelector(".coluna-lista") || col).appendChild(card);
        }
        atualizarContadores();
      };

      const ligarCard = (card) => {
        card.setAttribute("draggable", "true");
        card.addEventListener("dragstart", (e) => {
          arrastado = card;
          card.classList.add("arrastando");
          e.dataTransfer?.setData("text/plain", card.dataset.id || card.textContent || "");
        });
        card.addEventListener("dragend", () => {
          card.classList.remove("arrastando");
          arrastado = null;
          for (const c of colunas) c.classList.remove("sobre");
        });

        // Botões de mover por teclado/toque para celular (390px) e acessibilidade.
        if (!card.querySelector(".item-quadro-mover") && colunas.length > 1) {
          const barra = document.createElement("div");
          barra.className = "item-quadro-mover";
          const mover = (dir) => {
            const colAtual = card.closest(".coluna");
            const idx = colunas.indexOf(colAtual);
            const alvo = colunas[idx + dir];
            if (!alvo) return;
            (alvo.querySelector(".coluna-lista") || alvo).appendChild(card);
            salvarEstado();
          };
          const esq = document.createElement("button");
          esq.type = "button";
          esq.dataset.mover = "-1";
          esq.textContent = "←";
          esq.setAttribute("aria-label", "Mover para coluna anterior");
          esq.addEventListener("click", () => mover(-1));
          const dir = document.createElement("button");
          dir.type = "button";
          dir.dataset.mover = "1";
          dir.textContent = "→";
          dir.setAttribute("aria-label", "Mover para próxima coluna");
          dir.addEventListener("click", () => mover(1));
          barra.append(esq, dir);
          card.appendChild(barra);
        }
      };

      for (const card of quadro.querySelectorAll(".item-quadro")) ligarCard(card);

      for (const col of colunas) {
        col.addEventListener("dragover", (e) => {
          if (!arrastado) return;
          e.preventDefault();
          col.classList.add("sobre");
        });
        col.addEventListener("dragleave", (e) => {
          if (!col.contains(e.relatedTarget)) col.classList.remove("sobre");
        });
        col.addEventListener("drop", (e) => {
          if (!arrastado) return;
          e.preventDefault();
          col.classList.remove("sobre");
          const lista = col.querySelector(".coluna-lista") || col;
          lista.appendChild(arrastado);
          salvarEstado();
        });
      }

      if (chave && window.timobot?.dados) {
        void window.timobot.dados.ler(chave).then(aplicarMapa);
        window.timobot.dados.ouvir(chave, aplicarMapa);
      }
      atualizarContadores();
    }
  }

  function hidratarTarefas(raiz) {
    for (const lista of raiz.querySelectorAll(".tarefas, [data-tarefas]")) {
      if (lista.dataset.tbTarefasProntas === "1") continue;
      lista.dataset.tbTarefasProntas = "1";
      const chave = lista.getAttribute("data-tarefas")?.trim() || "";
      const itens = [...lista.querySelectorAll(".tarefa")];

      const sincronizarClasses = () => {
        for (const item of itens) {
          const cb = item.querySelector('input[type="checkbox"]');
          if (cb) item.classList.toggle("feita", cb.checked);
        }
      };

      const salvar = () => {
        sincronizarClasses();
        if (!chave || !window.timobot?.dados) return;
        const estado = {};
        itens.forEach((item, i) => {
          const cb = item.querySelector('input[type="checkbox"]');
          const id = item.dataset.id || cb?.id || `t_${i}`;
          if (cb) estado[id] = cb.checked;
        });
        void window.timobot.dados.guardar(chave, estado).catch(() => {});
      };

      const aplicar = (estado) => {
        if (!estado || typeof estado !== "object") return;
        itens.forEach((item, i) => {
          const cb = item.querySelector('input[type="checkbox"]');
          const id = item.dataset.id || cb?.id || `t_${i}`;
          if (cb && typeof estado[id] === "boolean") cb.checked = estado[id];
        });
        sincronizarClasses();
      };

      for (const item of itens) {
        const cb = item.querySelector('input[type="checkbox"]');
        if (cb) cb.addEventListener("change", salvar);
      }

      if (chave && window.timobot?.dados) {
        void window.timobot.dados.ler(chave).then(aplicar);
        window.timobot.dados.ouvir(chave, aplicar);
      }
      sincronizarClasses();
    }
  }

  function hidratar(raiz = document) {
    hidratarTabelas(raiz);
    hidratarAbas(raiz);
    hidratarQuadros(raiz);
    hidratarTarefas(raiz);
    window.timobot?.hidratarGraficos?.(raiz);
  }

  window.timobot = Object.assign(window.timobot || {}, { hidratar });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => hidratar(document));
  } else {
    hidratar(document);
  }
})();
