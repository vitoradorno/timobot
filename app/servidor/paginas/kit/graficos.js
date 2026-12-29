// Adaptado de Rakazo (Apache 2.0): packages/page-kit/src/kit/charts.tsx (ideia de espaçamento de rótulos no eixo X).
// Gráficos SVG sem dependências para o Kit de Página do Timobot: linha, barra, barra-deitada, rosca, area, faisca.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const VARS_COR = ["--pg-c1", "--pg-c2", "--pg-c3", "--pg-c4", "--pg-c5", "--pg-c6"];
  const FALLBACK_CORES = ["#1084fe", "#ff9800", "#009e73", "#8b5cf6", "#c21d2e", "#0284c7"];

  let dicaEl = null;
  function obterDica() {
    if (!dicaEl) {
      dicaEl = document.createElement("div");
      dicaEl.className = "grafico-dica";
      dicaEl.setAttribute("role", "tooltip");
      document.body.appendChild(dicaEl);
    }
    return dicaEl;
  }

  function mostrarDica(ev, titulo, linhas) {
    const el = obterDica();
    el.textContent = "";
    if (titulo) {
      const st = document.createElement("strong");
      st.textContent = titulo;
      el.appendChild(st);
    }
    for (const l of linhas) {
      const row = document.createElement("div");
      row.className = "grafico-dica-linha";
      const esq = document.createElement("span");
      esq.style.display = "inline-flex";
      esq.style.alignItems = "center";
      esq.style.gap = "6px";
      if (l.cor) {
        const dot = document.createElement("span");
        dot.className = "grafico-cor";
        dot.style.background = l.cor;
        esq.appendChild(dot);
      }
      const txt = document.createElement("span");
      txt.textContent = l.nome;
      esq.appendChild(txt);
      const val = document.createElement("span");
      val.style.fontWeight = "520";
      val.textContent = l.valor;
      row.append(esq, val);
      el.appendChild(row);
    }
    el.classList.add("visivel");
    const pad = 12;
    const rect = el.getBoundingClientRect();
    let x = ev.clientX + 14;
    let y = ev.clientY - rect.height - 10;
    if (x + rect.width > window.innerWidth - pad) x = Math.max(pad, ev.clientX - rect.width - 14);
    if (y < pad) y = Math.min(window.innerHeight - rect.height - pad, ev.clientY + 14);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  function esconderDica() {
    if (dicaEl) dicaEl.classList.remove("visivel");
  }

  function svgEl(tag, attrs = {}, texto) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    if (texto !== undefined) el.textContent = String(texto);
    return el;
  }

  function lerCores() {
    const estilo = getComputedStyle(document.documentElement);
    return VARS_COR.map((v, i) => estilo.getPropertyValue(v).trim() || FALLBACK_CORES[i]);
  }

  function lerTema() {
    const estilo = getComputedStyle(document.documentElement);
    return {
      texto: estilo.getPropertyValue("--pg-texto").trim() || "#1c1c1c",
      sec: estilo.getPropertyValue("--pg-sec").trim() || "#636363",
      borda: estilo.getPropertyValue("--pg-borda").trim() || "#e6e6e6",
      fundo: estilo.getPropertyValue("--pg-superficie").trim() || "#ffffff",
      areaOp: Number(estilo.getPropertyValue("--pg-area-op").trim() || "0.16"),
    };
  }

  function formatarNumero(n, unidade = "") {
    if (!Number.isFinite(n)) return "—";
    const abs = Math.abs(n);
    let corpo;
    if (abs >= 1_000_000) corpo = `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} M`;
    else if (abs >= 10_000) corpo = `${(n / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
    else corpo = n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    if (!unidade) return corpo;
    if (unidade === "R$" || unidade === "US$" || unidade === "$") return `${unidade} ${corpo}`;
    return `${corpo}${unidade.startsWith("%") ? "" : " "}${unidade}`;
  }

  function escalaBonita(minVal, maxVal, opcoes = {}) {
    const passos = opcoes.passos || 4;
    const forcarZero = opcoes.forcarZero !== false;
    let lo = forcarZero ? Math.min(0, minVal) : minVal;
    let hi = forcarZero ? Math.max(0, maxVal) : maxVal;
    if (!forcarZero && hi > lo) {
      const margem = (hi - lo) * 0.14;
      lo = Math.max(0, lo - margem);
      hi = hi + margem;
    }
    if (hi === lo) hi = lo + 10;
    const bruto = (hi - lo) / passos;
    const mag = 10 ** Math.floor(Math.log10(Math.abs(bruto) || 1));
    const norm = bruto / mag;
    const passo = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    const inicio = Math.floor(lo / passo) * passo;
    const fim = Math.ceil(hi / passo) * passo;
    const marcas = [];
    for (let v = inicio; v <= fim + passo * 0.001; v += passo) marcas.push(Math.round(v * 1e6) / 1e6);
    return { min: inicio, max: fim, marcas };
  }

  function larguraEixoY(marcas, unidade) {
    let maior = 0;
    for (const m of marcas) {
      maior = Math.max(maior, formatarNumero(m, unidade).length);
    }
    return Math.min(96, Math.max(46, Math.ceil(maior * 6.9) + 14));
  }

  function escolherRotulosX(rotulos, largura) {
    const n = rotulos.length;
    if (n <= 2) return rotulos.map((_, i) => i);
    const maiorTxt = Math.max(...rotulos.map((r) => Math.min(14, r.length)));
    const larguraPorRotulo = Math.max(42, maiorTxt * 6.8 + 14);
    const maxCabem = Math.max(2, Math.floor(largura / larguraPorRotulo));
    if (n <= maxCabem) return rotulos.map((_, i) => i);
    const passo = Math.ceil((n - 1) / (maxCabem - 1));
    const idx = [];
    for (let i = 0; i < n - 1; i += passo) idx.push(i);
    if (n - 1 - idx[idx.length - 1] < passo * 0.65 && idx.length > 1) idx.pop();
    idx.push(n - 1);
    return idx;
  }

  function normalizarSeries(op) {
    const cores = lerCores();
    if (Array.isArray(op.series) && op.series.length > 0) {
      const rotulos = Array.isArray(op.rotulos) ? op.rotulos.map(String) : [];
      return {
        rotulos,
        series: op.series.map((s, i) => ({
          nome: String(s.nome ?? `Série ${i + 1}`),
          cor: s.cor || cores[i % cores.length],
          valores: (Array.isArray(s.valores) ? s.valores : []).map((v) => Number(v)),
        })),
      };
    }
    const pontos = Array.isArray(op.dados) ? op.dados : [];
    return {
      rotulos: pontos.map((p, i) => String(p.rotulo ?? p.nome ?? p.x ?? i + 1)),
      series: [
        {
          nome: String(op.serie ?? op.titulo ?? "Valor"),
          cor: op.cor || cores[0],
          valores: pontos.map((p) => Number(p.valor ?? p.y ?? 0)),
        },
      ],
    };
  }

  function montarLegenda(container, itens) {
    if (itens.length === 0) return;
    const leg = document.createElement("div");
    leg.className = "grafico-legenda";
    for (const it of itens) {
      const span = document.createElement("span");
      span.className = "grafico-legenda-item";
      const cor = document.createElement("span");
      cor.className = "grafico-cor";
      cor.style.background = it.cor;
      const txt = document.createElement("span");
      txt.textContent = it.texto;
      span.append(cor, txt);
      leg.appendChild(span);
    }
    container.appendChild(leg);
  }

  function desenharLinhaOuArea(container, op, ehArea) {
    const { rotulos, series } = normalizarSeries(op);
    const tema = lerTema();
    const unidade = op.unidade || "";
    const todosValores = series.flatMap((s) => s.valores).filter(Number.isFinite);
    if (rotulos.length === 0 || todosValores.length === 0) {
      container.innerHTML = `<div class="vazio"><strong>Sem dados para o gráfico</strong></div>`;
      return;
    }

    const minV = Math.min(...todosValores);
    const maxV = Math.max(...todosValores);
    // Para linha (não área), quando os valores variam numa faixa estreita longe de zero, aproxima o eixo Y.
    const faixaEstreita = !ehArea && op.baseZero !== true && minV > 0 && (maxV - minV) / maxV < 0.45;
    const esc = escalaBonita(minV, maxV, { forcarZero: !faixaEstreita });

    const largura = Math.max(260, Math.round(container.clientWidth || 560));
    const altura = Number(op.altura) || 230;
    const pad = { top: 14, right: 14, bottom: 28, left: larguraEixoY(esc.marcas, unidade) };
    const w = Math.max(120, largura - pad.left - pad.right);
    const h = altura - pad.top - pad.bottom;

    const xDe = (i) => pad.left + (rotulos.length === 1 ? w / 2 : (i / (rotulos.length - 1)) * w);
    const yDe = (v) => pad.top + h - ((v - esc.min) / (esc.max - esc.min || 1)) * h;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${largura} ${altura}`,
      role: "img",
      "aria-label": op.titulo || (ehArea ? "Gráfico de área" : "Gráfico de linha"),
    });

    for (const m of esc.marcas) {
      const y = yDe(m);
      svg.appendChild(svgEl("line", { x1: pad.left, x2: largura - pad.right, y1: y, y2: y, stroke: tema.borda, "stroke-dasharray": m === esc.min ? "" : "3 3" }));
      svg.appendChild(svgEl("text", { x: pad.left - 8, y: y + 4, "text-anchor": "end", fill: tema.sec, "font-size": 11 }, formatarNumero(m, unidade)));
    }

    const visiveisX = escolherRotulosX(rotulos, w);
    for (const idx of visiveisX) {
      const x = xDe(idx);
      const ancora = idx === 0 ? "start" : idx === rotulos.length - 1 ? "end" : "middle";
      svg.appendChild(svgEl("text", { x, y: altura - 6, "text-anchor": ancora, fill: tema.sec, "font-size": 11 }, rotulos[idx].slice(0, 14)));
    }

    for (const s of series) {
      const pts = s.valores.map((v, i) => (Number.isFinite(v) ? [xDe(i), yDe(v)] : null)).filter(Boolean);
      if (pts.length === 0) continue;
      const d = pts.map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      if (ehArea || (series.length === 1 && op.preencher !== false)) {
        const baseY = yDe(esc.min);
        const dArea = `${d} L${pts[pts.length - 1][0].toFixed(1)},${baseY.toFixed(1)} L${pts[0][0].toFixed(1)},${baseY.toFixed(1)} Z`;
        svg.appendChild(svgEl("path", { d: dArea, fill: s.cor, opacity: ehArea ? tema.areaOp : tema.areaOp * 0.55 }));
      }
      svg.appendChild(svgEl("path", { d, fill: "none", stroke: s.cor, "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      for (const [x, y] of pts) {
        svg.appendChild(svgEl("circle", { cx: x, cy: y, r: pts.length <= 16 ? 3.2 : 2, fill: s.cor, stroke: tema.fundo, "stroke-width": 1.4 }));
      }
    }

    const guia = svgEl("line", { y1: pad.top, y2: pad.top + h, stroke: tema.sec, "stroke-width": 1, "stroke-dasharray": "2 2", opacity: 0 });
    svg.appendChild(guia);

    const faixa = w / Math.max(1, rotulos.length);
    for (let i = 0; i < rotulos.length; i++) {
      const cx = xDe(i);
      const hit = svgEl("rect", { x: Math.max(pad.left, cx - faixa / 2), y: pad.top, width: faixa, height: h, fill: "transparent", style: "cursor:crosshair" });
      hit.addEventListener("pointermove", (ev) => {
        guia.setAttribute("x1", String(cx));
        guia.setAttribute("x2", String(cx));
        guia.setAttribute("opacity", "0.6");
        mostrarDica(
          ev,
          rotulos[i],
          series.map((s) => ({ nome: s.nome, cor: s.cor, valor: formatarNumero(s.valores[i], unidade) })),
        );
      });
      hit.addEventListener("pointerleave", () => {
        guia.setAttribute("opacity", "0");
        esconderDica();
      });
      svg.appendChild(hit);
    }

    container.appendChild(svg);
    if (op.legenda !== false && series.length > 1) {
      montarLegenda(container, series.map((s) => ({ cor: s.cor, texto: s.nome })));
    }
  }

  function desenharBarra(container, op) {
    const { rotulos, series } = normalizarSeries(op);
    const tema = lerTema();
    const unidade = op.unidade || "";
    const todos = series.flatMap((s) => s.valores).filter(Number.isFinite);
    if (rotulos.length === 0 || todos.length === 0) {
      container.innerHTML = `<div class="vazio"><strong>Sem dados para o gráfico</strong></div>`;
      return;
    }

    const esc = escalaBonita(Math.min(0, ...todos), Math.max(0, ...todos), { forcarZero: true });
    const largura = Math.max(240, Math.round(container.clientWidth || 560));
    const altura = Number(op.altura) || 230;
    const pad = { top: 14, right: 10, bottom: 30, left: larguraEixoY(esc.marcas, unidade) };
    const w = Math.max(120, largura - pad.left - pad.right);
    const h = altura - pad.top - pad.bottom;

    const yDe = (v) => pad.top + h - ((v - esc.min) / (esc.max - esc.min || 1)) * h;
    const yZero = yDe(0);

    const svg = svgEl("svg", { viewBox: `0 0 ${largura} ${altura}`, role: "img", "aria-label": op.titulo || "Gráfico de barras" });

    for (const m of esc.marcas) {
      const y = yDe(m);
      svg.appendChild(svgEl("line", { x1: pad.left, x2: largura - pad.right, y1: y, y2: y, stroke: tema.borda, "stroke-dasharray": m === 0 ? "" : "3 3" }));
      svg.appendChild(svgEl("text", { x: pad.left - 8, y: y + 4, "text-anchor": "end", fill: tema.sec, "font-size": 11 }, formatarNumero(m, unidade)));
    }

    const grupoW = w / rotulos.length;
    const grupoPad = Math.min(14, grupoW * 0.22);
    const subW = Math.max(6, (grupoW - grupoPad) / series.length - (series.length > 1 ? 3 : 0));
    const visiveisX = new Set(escolherRotulosX(rotulos, w));

    for (let i = 0; i < rotulos.length; i++) {
      const gx = pad.left + i * grupoW + grupoPad / 2;
      for (let j = 0; j < series.length; j++) {
        const s = series[j];
        const val = s.valores[i];
        if (!Number.isFinite(val)) continue;
        const bx = gx + j * (subW + 3);
        const by = val >= 0 ? yDe(val) : yZero;
        const bh = Math.max(2, Math.abs(yDe(val) - yZero));
        const r = svgEl("rect", { x: bx, y: by, width: subW, height: bh, rx: Math.min(5, subW / 2), fill: s.cor, style: "transition:opacity 120ms;cursor:pointer" });
        r.addEventListener("pointermove", (ev) => {
          r.setAttribute("opacity", "0.82");
          mostrarDica(ev, rotulos[i], [{ nome: s.nome, cor: s.cor, valor: formatarNumero(val, unidade) }]);
        });
        r.addEventListener("pointerleave", () => {
          r.setAttribute("opacity", "1");
          esconderDica();
        });
        svg.appendChild(r);
      }
      if (visiveisX.has(i)) {
        svg.appendChild(svgEl("text", {
          x: pad.left + i * grupoW + grupoW / 2,
          y: altura - 8,
          "text-anchor": "middle",
          fill: tema.sec,
          "font-size": 11,
        }, rotulos[i].slice(0, 12)));
      }
    }

    container.appendChild(svg);
    if (op.legenda !== false && series.length > 1) {
      montarLegenda(container, series.map((s) => ({ cor: s.cor, texto: s.nome })));
    }
  }

  /**
   * Barra deitada com rótulo e valor na linha de cima e barra em largura total embaixo:
   * evita qualquer sobreposição mesmo em cartões estreitos ou em 390 px.
   */
  function desenharBarraDeitada(container, op) {
    const dados = Array.isArray(op.dados) ? op.dados : [];
    const tema = lerTema();
    const cores = lerCores();
    const unidade = op.unidade || "";
    if (dados.length === 0) {
      container.innerHTML = `<div class="vazio"><strong>Sem dados para o gráfico</strong></div>`;
      return;
    }

    const largura = Math.max(220, Math.round(container.clientWidth || 440));
    const maxVal = Math.max(1, ...dados.map((d) => Math.abs(Number(d.valor ?? 0))));
    const linhaH = 42;
    const altura = dados.length * linhaH + 4;
    const maxCharsNome = Math.max(16, Math.floor((largura - 78) / 7));

    const svg = svgEl("svg", { viewBox: `0 0 ${largura} ${altura}`, role: "img", "aria-label": op.titulo || "Gráfico de barras horizontais" });

    dados.forEach((d, i) => {
      const y = i * linhaH + 4;
      const val = Number(d.valor ?? 0);
      const cor = d.cor || (op.colorido ? cores[i % cores.length] : cores[0]);
      const nome = String(d.rotulo ?? d.nome ?? `Item ${i + 1}`);
      const curto = nome.length > maxCharsNome ? `${nome.slice(0, maxCharsNome - 1)}…` : nome;
      const bw = Math.max(4, (Math.abs(val) / maxVal) * largura);

      svg.appendChild(svgEl("text", { x: 0, y: y + 12, fill: tema.texto, "font-size": 12.5, "font-weight": 440 }, curto));
      svg.appendChild(svgEl("text", { x: largura, y: y + 12, "text-anchor": "end", fill: tema.sec, "font-size": 12, "font-weight": 520 }, formatarNumero(val, unidade)));
      svg.appendChild(svgEl("rect", { x: 0, y: y + 20, width: largura, height: 10, rx: 5, fill: tema.borda, opacity: 0.55 }));
      const barra = svgEl("rect", { x: 0, y: y + 20, width: bw, height: 10, rx: 5, fill: cor, style: "cursor:pointer;transition:opacity 120ms" });
      barra.addEventListener("pointermove", (ev) => {
        barra.setAttribute("opacity", "0.82");
        mostrarDica(ev, nome, [{ nome: op.serie || "Valor", cor, valor: formatarNumero(val, unidade) }]);
      });
      barra.addEventListener("pointerleave", () => {
        barra.setAttribute("opacity", "1");
        esconderDica();
      });
      svg.appendChild(barra);
    });

    container.appendChild(svg);
  }

  function desenharRosca(container, op) {
    const dados = (Array.isArray(op.dados) ? op.dados : []).filter((d) => Number(d.valor ?? 0) > 0);
    const tema = lerTema();
    const cores = lerCores();
    const unidade = op.unidade || "";
    const total = dados.reduce((s, d) => s + Number(d.valor ?? 0), 0);
    if (dados.length === 0 || total <= 0) {
      container.innerHTML = `<div class="vazio"><strong>Sem dados para o gráfico</strong></div>`;
      return;
    }

    const tam = 196;
    const cx = tam / 2;
    const cy = tam / 2;
    const r = 74;
    const esp = 22;
    const circ = 2 * Math.PI * r;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${tam} ${tam}`,
      style: "max-width:204px;margin:0 auto",
      role: "img",
      "aria-label": op.titulo || "Gráfico de rosca",
    });

    let acum = 0;
    const itensLegenda = [];
    dados.forEach((d, i) => {
      const val = Number(d.valor ?? 0);
      const frac = val / total;
      const cor = d.cor || cores[i % cores.length];
      const nome = String(d.rotulo ?? d.nome ?? `Item ${i + 1}`);
      const pct = `${Math.round(frac * 100)}%`;
      const arco = svgEl("circle", {
        cx, cy, r,
        fill: "none",
        stroke: cor,
        "stroke-width": esp,
        "stroke-dasharray": `${Math.max(1, frac * circ - 1.5)} ${circ}`,
        "stroke-dashoffset": -(acum * circ),
        transform: `rotate(-90 ${cx} ${cy})`,
        style: "cursor:pointer;transition:opacity 120ms",
      });
      arco.addEventListener("pointermove", (ev) => {
        arco.setAttribute("opacity", "0.82");
        mostrarDica(ev, nome, [{ nome: pct, cor, valor: formatarNumero(val, unidade) }]);
      });
      arco.addEventListener("pointerleave", () => {
        arco.setAttribute("opacity", "1");
        esconderDica();
      });
      svg.appendChild(arco);
      acum += frac;
      itensLegenda.push({ cor, texto: `${nome} (${pct})` });
    });

    const textoTotal = formatarNumero(total, unidade);
    const tamFonte = textoTotal.length > 9 ? 15 : 18;
    svg.appendChild(svgEl("text", { x: cx, y: cy - 2, "text-anchor": "middle", fill: tema.texto, "font-size": tamFonte, "font-weight": 560 }, textoTotal));
    svg.appendChild(svgEl("text", { x: cx, y: cy + 16, "text-anchor": "middle", fill: tema.sec, "font-size": 11.5 }, op.centro || "Total"));

    container.appendChild(svg);
    if (op.legenda !== false) montarLegenda(container, itensLegenda);
  }

  function desenharFaisca(container, op) {
    const lista = Array.isArray(op.valores)
      ? op.valores.map(Number)
      : (Array.isArray(op.dados) ? op.dados.map((d) => Number(typeof d === "number" ? d : d.valor ?? 0)) : []);
    const validos = lista.filter(Number.isFinite);
    if (validos.length < 2) return;
    const cores = lerCores();
    const tema = lerTema();
    const cor = op.cor || cores[0];
    const largura = Math.max(100, Math.round(container.clientWidth || 160));
    const altura = Number(op.altura) || 36;
    const min = Math.min(...validos);
    const max = Math.max(...validos);
    const span = max - min || 1;
    const pts = validos.map((v, i) => [
      2 + (i / (validos.length - 1)) * (largura - 6),
      altura - 4 - ((v - min) / span) * (altura - 10),
    ]);
    const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const dArea = `${d} L${pts[pts.length - 1][0].toFixed(1)},${altura} L${pts[0][0].toFixed(1)},${altura} Z`;

    const svg = svgEl("svg", { viewBox: `0 0 ${largura} ${altura}`, role: "img", "aria-label": op.titulo || "Tendência" });
    svg.appendChild(svgEl("path", { d: dArea, fill: cor, opacity: tema.areaOp }));
    svg.appendChild(svgEl("path", { d, fill: "none", stroke: cor, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    const ult = pts[pts.length - 1];
    svg.appendChild(svgEl("circle", { cx: ult[0], cy: ult[1], r: 3, fill: cor }));
    container.appendChild(svg);
  }

  const desenhos = new WeakMap();

  function renderizarGrafico(el, op) {
    desenhos.set(el, op);
    el.classList.add("grafico");
    el.textContent = "";
    const tipo = String(op.tipo || el.dataset.grafico || "barra").toLowerCase();
    if (tipo === "linha") desenharLinhaOuArea(el, op, false);
    else if (tipo === "area") desenharLinhaOuArea(el, op, true);
    else if (tipo === "barra-deitada" || tipo === "horizontal") desenharBarraDeitada(el, op);
    else if (tipo === "rosca" || tipo === "pizza") desenharRosca(el, op);
    else if (tipo === "faisca" || tipo === "sparkline") desenharFaisca(el, op);
    else desenharBarra(el, op);
  }

  function lerConfigDeclarativa(el) {
    const scriptJson = el.querySelector('script[type="application/json"]');
    let op = {};
    if (scriptJson) {
      try { op = JSON.parse(scriptJson.textContent || "{}"); } catch {}
    } else if (el.dataset.opcoes) {
      try { op = JSON.parse(el.dataset.opcoes); } catch {}
    } else if (el.dataset.dados) {
      try {
        const parsed = JSON.parse(el.dataset.dados);
        op = Array.isArray(parsed) ? { dados: parsed } : parsed;
      } catch {}
    }
    op.tipo = op.tipo || el.dataset.grafico;
    if (el.dataset.unidade && !op.unidade) op.unidade = el.dataset.unidade;
    if (el.dataset.titulo && !op.titulo) op.titulo = el.dataset.titulo;
    return op;
  }

  function hidratarGraficos(raiz = document) {
    const nos = raiz.querySelectorAll("[data-grafico]");
    for (const el of nos) {
      if (desenhos.has(el)) continue;
      const op = lerConfigDeclarativa(el);
      renderizarGrafico(el, op);
      if (typeof ResizeObserver !== "undefined") {
        let ultimaLargura = el.clientWidth;
        let rafId = 0;
        const obs = new ResizeObserver(() => {
          if (rafId) cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            if (Math.abs(el.clientWidth - ultimaLargura) < 4) return;
            ultimaLargura = el.clientWidth;
            const atual = desenhos.get(el);
            if (atual) renderizarGrafico(el, atual);
          });
        });
        obs.observe(el);
      }
    }
  }

  new MutationObserver(() => {
    for (const el of document.querySelectorAll(".grafico")) {
      const op = desenhos.get(el);
      if (op) renderizarGrafico(el, op);
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });

  window.timobot = Object.assign(window.timobot || {}, {
    grafico: renderizarGrafico,
    hidratarGraficos,
  });
})();
