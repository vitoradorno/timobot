/**
 * Guia curto do Kit de Página enviado para a IA na descrição de `criar_pagina`.
 * Mantido enxuto (abaixo de 2.500 tokens) com 3 exemplos inteiros prontos para adaptar.
 */
export const GUIA_KIT_PAGINA = `Cria uma página HTML na biblioteca e mostra um cartão na conversa.
A página roda isolada (sem rede, sem CDN, sem imagens externas) e o servidor injeta automaticamente o Kit do Timobot: fonte Geist, tema claro e escuro acompanhando o app, layout responsivo em 390 px, componentes interativos, gráficos SVG e persistência real de dados.

Use o Kit em vez de inventar CSS gigante. Regras: dados reais (nunca invente sem avisar), português claro, uma ação principal (.btn-primario), sem rolagem horizontal em 390 px.

CLASSES DO KIT
- Estrutura: .pagina (container 960 px), .topo (.topo-texto + .acoes), .sub, .pilha, .linha, .grade / .grade-2 / .grade-3 / .grade-4
- Cartões e números: .cartao (.cartao-topo), .numero (.rotulo, .valor, .delta + .sobe|.desce|.aviso)
- Botões e etiquetas: .btn (.btn-primario, .btn-suave, .btn-perigo, .btn-sm), .etiqueta (.ok, .aviso, .erro, .info)
- Formulário: .form, .campo (label + input/select/textarea)
- Tabela interativa: <div class="tabela-wrap"><table class="tabela" data-ordenar data-filtrar="Buscar..."> (classe .num para colunas numéricas)
- Abas: <div class="abas" data-abas><div class="aba-lista"><button class="aba ativa" data-aba="a">...</button></div><div class="aba-painel" data-painel="a">...</div></div>
- Linha do tempo: .linha-tempo > .marco (.ok|.agora|.erro) com .marco-data, .marco-titulo, .marco-texto
- Quadro Kanban com arrastar (salva automático se passar chave em data-quadro): .quadro[data-quadro="chave"] > .coluna[data-coluna="id"] > .coluna-topo (.coluna-contagem) + .coluna-lista > .item-quadro[data-id="id"] (.item-quadro-titulo, .item-quadro-meta)
- Tarefas (salva automático com data-tarefas): .tarefas[data-tarefas="chave"] > label.tarefa[data-id="id"] > input[type=checkbox] + span.tarefa-texto
- Estado vazio: .vazio (strong + p + .btn)

GRÁFICOS SVG (sem biblioteca externa)
Coloque <div data-grafico="TIPO" data-unidade="R$"> com <script type="application/json">{...}</script> dentro, ou chame timobot.grafico(el, opcoes).
Tipos: linha, area, barra, barra-deitada, rosca, faisca.
- 1 série: {"dados":[{"rotulo":"Jan","valor":120},{"rotulo":"Fev","valor":165}]}
- Várias séries (linha/area/barra): {"rotulos":["Jan","Fev"],"series":[{"nome":"Receita","valores":[120,165]},{"nome":"Meta","valores":[110,150]}]}
- Faísca (dentro de .numero): <div class="faisca-wrap" data-grafico="faisca" data-dados="[12,18,15,24,30]"></div>

GUARDAR DADOS E FALAR COM O BOT
- await timobot.dados.ler("chave") / ler()
- await timobot.dados.guardar("chave", valorJson) (até 100 chaves, 256 KB por valor, 5 MB por página; atualiza ao vivo em outras janelas e você lê/muda com pagina_dados)
- timobot.dados.ouvir("chave", (novoValor) => { ... })
- localStorage também é salvo no banco automaticamente.
- timobot.pedir("texto") preenche o campo da conversa sem enviar sozinho.

EXEMPLO 1 (Painel de métricas com gráficos e tabela)
<main class="pagina">
  <header class="topo">
    <div class="topo-texto"><h1>Vendas do trimestre</h1><p class="sub">Atualizado em 27/12</p></div>
    <div class="acoes"><button class="btn btn-primario" onclick="timobot.pedir('Atualize os números de vendas com dezembro')">Atualizar dados</button></div>
  </header>
  <section class="grade-3">
    <div class="numero"><span class="rotulo">Receita total</span><strong class="valor">R$ 184,2 mil</strong><span class="delta sobe">+14% vs mês anterior</span><div class="faisca-wrap" data-grafico="faisca" data-dados="[48,54,61,59,68,74]"></div></div>
    <div class="numero"><span class="rotulo">Pedidos pagos</span><strong class="valor">412</strong><span class="delta sobe">+32 na semana</span></div>
    <div class="numero"><span class="rotulo">Ticket médio</span><strong class="valor">R$ 447</strong><span class="delta aviso">Estável</span></div>
  </section>
  <section class="cartao">
    <div class="cartao-topo"><h2>Evolução mensal</h2><span class="etiqueta ok">Acima da meta</span></div>
    <div data-grafico="linha" data-unidade="R$"><script type="application/json">{"rotulos":["Out","Nov","Dez"],"series":[{"nome":"Realizado","valores":[52400,61200,70600]},{"nome":"Meta","valores":[50000,58000,65000]}]}</script></div>
  </section>
  <section class="cartao">
    <h2>Por canal</h2>
    <div class="tabela-wrap"><table class="tabela" data-ordenar data-filtrar="Filtrar canal">
      <thead><tr><th>Canal</th><th class="num">Pedidos</th><th class="num">Receita</th><th>Status</th></tr></thead>
      <tbody>
        <tr><td>Site próprio</td><td class="num">230</td><td class="num">R$ 108.500</td><td><span class="etiqueta ok">Crescendo</span></td></tr>
        <tr><td>WhatsApp</td><td class="num">118</td><td class="num">R$ 51.200</td><td><span class="etiqueta info">Estável</span></td></tr>
        <tr><td>Indicação</td><td class="num">64</td><td class="num">R$ 24.500</td><td><span class="etiqueta aviso">Revisar</span></td></tr>
      </tbody>
    </table></div>
  </section>
</main>

EXEMPLO 2 (Lista e quadro que guardam dados)
<main class="pagina">
  <header class="topo">
    <div class="topo-texto"><h1>Lançamento da loja</h1><p class="sub">O que você marcar fica salvo</p></div>
    <div class="acoes"><button class="btn" onclick="timobot.pedir('Revise as tarefas pendentes desta página')">Pedir revisão</button></div>
  </header>
  <section class="cartao">
    <h2>Checklist rápido</h2>
    <div class="tarefas" data-tarefas="checklist">
      <label class="tarefa" data-id="t1"><input type="checkbox"><span class="tarefa-texto">Conferir fotos dos produtos</span></label>
      <label class="tarefa" data-id="t2"><input type="checkbox"><span class="tarefa-texto">Testar frete e pagamento</span></label>
    </div>
  </section>
  <section class="quadro" data-quadro="etapas">
    <div class="coluna" data-coluna="fazer"><div class="coluna-topo"><span>A fazer</span><span class="etiqueta coluna-contagem">1</span></div><div class="coluna-lista"><div class="item-quadro" data-id="c1"><div class="item-quadro-titulo">Ajustar banner da capa</div><div class="item-quadro-meta"><span class="etiqueta aviso">Alta</span></div></div></div></div>
    <div class="coluna" data-coluna="feito"><div class="coluna-topo"><span>Concluído</span><span class="etiqueta ok coluna-contagem">1</span></div><div class="coluna-lista"><div class="item-quadro" data-id="c2"><div class="item-quadro-titulo">Cadastrar domínio</div><div class="item-quadro-meta"><span class="etiqueta ok">Pronto</span></div></div></div></div>
  </section>
</main>

EXEMPLO 3 (Relatório com abas, linha do tempo e gráficos de rosca e barra deitada)
<main class="pagina">
  <header class="topo"><div class="topo-texto"><h1>Balanço de atendimento</h1><p class="sub">Últimos 30 dias</p></div></header>
  <div class="abas" data-abas>
    <div class="aba-lista">
      <button class="aba ativa" data-aba="resumo">Resumo</button>
      <button class="aba" data-aba="cronograma">Histórico</button>
    </div>
    <div class="aba-painel grade-2" data-painel="resumo">
      <div class="cartao"><h2>Motivos</h2><div data-grafico="rosca"><script type="application/json">{"centro":"Chamados","dados":[{"rotulo":"Entrega","valor":48},{"rotulo":"Troca","valor":27},{"rotulo":"Pagamento","valor":15}]}</script></div></div>
      <div class="cartao"><h2>Tempo por fila (min)</h2><div data-grafico="barra-deitada" data-unidade="min"><script type="application/json">{"dados":[{"rotulo":"Chat ao vivo","valor":4},{"rotulo":"WhatsApp","valor":11},{"rotulo":"E-mail","valor":42}]}</script></div></div>
    </div>
    <div class="aba-painel cartao" data-painel="cronograma" hidden>
      <div class="linha-tempo">
        <div class="marco ok"><span class="marco-data">10/12</span><strong class="marco-titulo">Nova fila de trocas</strong><p class="marco-texto">Tempo médio caiu de 28 para 11 min.</p></div>
        <div class="marco agora"><span class="marco-data">27/12</span><strong class="marco-titulo">Meta de fim de ano</strong><p class="marco-texto">Responder 95% no mesmo dia.</p></div>
      </div>
    </div>
  </div>
</main>`;
