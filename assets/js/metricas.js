/* Métricas da vidraçaria — gráficos em SVG próprio, sem bibliotecas.
   Uso: VDMetricas.render(container, VD.api) */
(function () {
  'use strict';

  var VD = window.VD || {};

  function esc(v) {
    if (typeof VD.esc === 'function') return VD.esc(v == null ? '' : String(v));
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtBRL(v) {
    if (typeof VD.fmtBRL === 'function') return VD.fmtBRL(Number(v) || 0);
    return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  function fmtNum(v, casas) {
    return (Number(v) || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: casas || 0, maximumFractionDigits: casas || 0
    });
  }
  function fmtPct(v) { return fmtNum(v, 1) + '%'; }
  function iso(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var dia = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + dia;
  }
  function primeiro(dados, chaves) {
    if (!dados) return undefined;
    for (var i = 0; i < chaves.length; i++) {
      if (dados[chaves[i]] !== undefined && dados[chaves[i]] !== null) return dados[chaves[i]];
    }
    return undefined;
  }

  var CARDS = [
    { rotulo: 'Faturamento', chaves: ['faturamento', 'receita', 'vendas', 'totalVendido'], fmt: fmtBRL },
    { rotulo: 'Ticket médio', chaves: ['ticketMedio', 'ticket_medio'], fmt: fmtBRL },
    { rotulo: 'Conversão', chaves: ['conversao', 'taxaConversao', 'conversaoPct'], fmt: fmtPct },
    { rotulo: 'm² vendidos', chaves: ['m2Vendidos', 'metrosQuadrados', 'm2', 'areaVendida'], fmt: function (v) { return fmtNum(v, 2) + ' m²'; } },
    { rotulo: 'Margem bruta', chaves: ['margemBruta', 'margem', 'margemBrutaPct'], fmt: fmtPct, ocultarSeNulo: true },
    { rotulo: 'Prazo médio', chaves: ['prazoMedio', 'prazoMedioDias', 'tempoMedioEntrega'], fmt: function (v) { return fmtNum(v, 1) + ' dias'; } },
    { rotulo: 'Pedidos atrasados', chaves: ['atrasados', 'pedidosAtrasados'], fmt: function (v) { return fmtNum(v, 0); }, menorMelhor: true },
    { rotulo: 'Retrabalho', chaves: ['retrabalho', 'retrabalhoPct', 'taxaRetrabalho', 'itensRetrabalho'], fmt: fmtPct, menorMelhor: true },
    { rotulo: 'Inadimplência', chaves: ['inadimplencia', 'inadimplenciaPct', 'valorVencido'], fmt: fmtPct, menorMelhor: true }
  ];

  function variacaoHtml(atual, anterior, menorMelhor) {
    if (anterior === undefined || anterior === null || Number(anterior) === 0) {
      return '<div class="texto-menor">sem período anterior comparável</div>';
    }
    var pct = ((Number(atual) - Number(anterior)) / Math.abs(Number(anterior))) * 100;
    var subiu = pct >= 0;
    var bom = menorMelhor ? !subiu : subiu;
    var cor = pct === 0 ? 'inherit' : (bom ? '#1e8449' : '#c0392b');
    return '<div style="color:' + cor + ';font-weight:700">' +
      (subiu ? '↑' : '↓') + ' ' + fmtNum(Math.abs(pct), 1) + '%</div>';
  }

  /* ---------- Gráficos SVG ---------- */
  function graficoBarras(titulo, dados, fmtValor) {
    // dados: [{rotulo, valor}]
    if (!dados.length) return '<div class="grafico"><h3>' + esc(titulo) + '</h3><p class="texto-menor">Sem dados no período.</p></div>';
    var L = 640, A = 300, margemE = 56, margemB = 46, margemT = 26;
    var max = Math.max.apply(null, dados.map(function (d) { return Math.abs(Number(d.valor) || 0); }).concat([1]));
    var areaL = L - margemE - 12, areaA = A - margemT - margemB;
    var passo = areaL / dados.length;
    var larguraBarra = Math.min(64, passo * 0.62);
    var partes = [];
    // grade horizontal (4 linhas)
    for (var g = 0; g <= 4; g++) {
      var y = margemT + areaA - (areaA * g / 4);
      partes.push('<line x1="' + margemE + '" y1="' + y + '" x2="' + (L - 12) + '" y2="' + y + '" stroke="rgba(128,128,128,.3)" stroke-width="1"/>');
      partes.push('<text x="' + (margemE - 6) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="currentColor">' +
        esc(fmtValor(max * g / 4)) + '</text>');
    }
    dados.forEach(function (d, i) {
      var v = Number(d.valor) || 0;
      var h = Math.max(0, (Math.abs(v) / max) * areaA);
      var x = margemE + passo * i + (passo - larguraBarra) / 2;
      var yTopo = margemT + areaA - h;
      partes.push('<rect x="' + x.toFixed(1) + '" y="' + yTopo.toFixed(1) + '" width="' + larguraBarra.toFixed(1) +
        '" height="' + h.toFixed(1) + '" rx="3" fill="#2e86c1"><title>' + esc(d.rotulo) + ': ' + esc(fmtValor(v)) + '</title></rect>');
      partes.push('<text x="' + (x + larguraBarra / 2).toFixed(1) + '" y="' + (yTopo - 5).toFixed(1) +
        '" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">' + esc(fmtValor(v)) + '</text>');
      var rotulo = String(d.rotulo);
      if (rotulo.length > 14) rotulo = rotulo.slice(0, 13) + '…';
      partes.push('<text x="' + (x + larguraBarra / 2).toFixed(1) + '" y="' + (A - margemB + 18) +
        '" text-anchor="middle" font-size="11" fill="currentColor">' + esc(rotulo) + '</text>');
    });
    return '<div class="grafico"><h3>' + esc(titulo) + '</h3>' +
      '<svg viewBox="0 0 ' + L + ' ' + A + '" width="100%" role="img" aria-label="' + esc(titulo) + '">' +
      partes.join('') + '</svg></div>';
  }

  function graficoBarrasHorizontais(titulo, dados, fmtValor) {
    if (!dados.length) return '<div class="grafico"><h3>' + esc(titulo) + '</h3><p class="texto-menor">Sem dados no período.</p></div>';
    var L = 640, alturaLinha = 34, margemE = 170, margemD = 96;
    var A = dados.length * alturaLinha + 16;
    var max = Math.max.apply(null, dados.map(function (d) { return Math.abs(Number(d.valor) || 0); }).concat([1]));
    var areaL = L - margemE - margemD;
    var partes = [];
    dados.forEach(function (d, i) {
      var v = Number(d.valor) || 0;
      var y = 8 + i * alturaLinha;
      var w = Math.max(0, (Math.abs(v) / max) * areaL);
      var rotulo = String(d.rotulo);
      if (rotulo.length > 26) rotulo = rotulo.slice(0, 25) + '…';
      partes.push('<text x="' + (margemE - 8) + '" y="' + (y + 16) + '" text-anchor="end" font-size="12" fill="currentColor">' + esc(rotulo) + '</text>');
      partes.push('<rect x="' + margemE + '" y="' + y + '" width="' + w.toFixed(1) + '" height="20" rx="3" fill="#27ae60"><title>' +
        esc(d.rotulo) + ': ' + esc(fmtValor(v)) + '</title></rect>');
      partes.push('<text x="' + (margemE + w + 6).toFixed(1) + '" y="' + (y + 16) + '" font-size="12" font-weight="700" fill="currentColor">' +
        esc(fmtValor(v)) + '</text>');
    });
    return '<div class="grafico"><h3>' + esc(titulo) + '</h3>' +
      '<svg viewBox="0 0 ' + L + ' ' + A + '" width="100%" role="img" aria-label="' + esc(titulo) + '">' +
      partes.join('') + '</svg></div>';
  }

  /* Normaliza coleções que podem vir como array de objetos ou mapa chave->valor */
  function normalizarSerie(colecao, chavesRotulo, chavesValor) {
    if (!colecao) return [];
    if (Array.isArray(colecao)) {
      return colecao.map(function (item) {
        if (item && typeof item === 'object') {
          return {
            rotulo: primeiro(item, chavesRotulo.concat(['rotulo', 'nome', 'label'])) || '—',
            valor: Number(primeiro(item, chavesValor.concat(['valor', 'total', 'quantidade', 'qtd']))) || 0,
            extra: item
          };
        }
        return { rotulo: String(item), valor: 0, extra: item };
      });
    }
    if (typeof colecao === 'object') {
      return Object.keys(colecao).map(function (chave) {
        var v = colecao[chave];
        var valor = (v && typeof v === 'object')
          ? Number(primeiro(v, chavesValor.concat(['valor', 'total', 'quantidade', 'qtd']))) || 0
          : Number(v) || 0;
        return { rotulo: chave, valor: valor, extra: v };
      });
    }
    return [];
  }

  function tabelaRanking(titulo, linhas, cabecalhoValor, fmtValor) {
    var corpo = linhas.length
      ? linhas.map(function (l, i) {
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(l.rotulo) + '</td><td class="valor">' + esc(fmtValor(l.valor)) + '</td></tr>';
        }).join('')
      : '<tr><td colspan="3" class="texto-menor">Sem dados no período.</td></tr>';
    return '<div><h3>' + esc(titulo) + '</h3><div style="overflow-x:auto">' +
      '<table class="tabela"><thead><tr><th>#</th><th>Item</th><th>' + esc(cabecalhoValor) + '</th></tr></thead>' +
      '<tbody>' + corpo + '</tbody></table></div></div>';
  }

  function render(container, api) {
    if (!container) return;
    var hoje = new Date();
    var inicioPadrao = new Date(hoje.getFullYear(), hoje.getMonth(), 1);

    container.innerHTML =
      '<form class="filtros" id="met-filtros">' +
      '  <label>Início <input type="date" id="met-inicio" value="' + iso(inicioPadrao) + '"></label>' +
      '  <label>Fim <input type="date" id="met-fim" value="' + iso(hoje) + '"></label>' +
      '  <button type="button" class="btn btn-secundario btn-pequeno" data-dias="7">7 dias</button>' +
      '  <button type="button" class="btn btn-secundario btn-pequeno" data-dias="30">30 dias</button>' +
      '  <button type="button" class="btn btn-secundario btn-pequeno" data-dias="90">90 dias</button>' +
      '  <button type="button" class="btn btn-secundario btn-pequeno" id="met-este-mes">Este mês</button>' +
      '  <button type="submit" class="btn btn-primario btn-pequeno">Atualizar</button>' +
      '</form>' +
      '<div id="met-erro"></div>' +
      '<div id="met-conteudo"><p class="texto-menor">Carregando métricas…</p></div>';

    var inpInicio = container.querySelector('#met-inicio');
    var inpFim = container.querySelector('#met-fim');
    var areaErro = container.querySelector('#met-erro');
    var areaConteudo = container.querySelector('#met-conteudo');

    function buscar() {
      areaErro.innerHTML = '';
      areaConteudo.innerHTML = '<p class="texto-menor">Carregando métricas…</p>';
      var inicio = inpInicio.value, fim = inpFim.value;
      if (inicio && fim && inicio > fim) {
        areaErro.innerHTML = '<div class="alerta alerta-erro">A data inicial é posterior à data final.</div>';
        areaConteudo.innerHTML = '';
        return;
      }
      Promise.resolve()
        .then(function () { return api('metricas', { inicio: inicio, fim: fim }); })
        .then(function (dados) { desenhar(dados || {}); })
        .catch(function (e) {
          areaConteudo.innerHTML = '';
          areaErro.innerHTML = '<div class="alerta alerta-erro">' +
            esc((e && e.message) || 'Erro ao carregar as métricas.') + '</div>';
        });
    }

    function desenhar(dados) {
      var atual = dados.atual || {};
      var anterior = dados.anterior || {};
      var graficos = dados.graficos || {
        faturamentoMensal: dados.faturamentoMensal,
        pedidosPorStatus: atual.pedidosPorStatus,
        vendasPorProduto: atual.vendasPorProduto
      };

      var cards = CARDS.map(function (card) {
        var valorAtual = primeiro(atual, card.chaves);
        if (card.ocultarSeNulo && (valorAtual === undefined || valorAtual === null)) return '';
        var valorAnterior = primeiro(anterior, card.chaves);
        return '<div class="metrica-card">' +
          '<div class="texto-menor">' + esc(card.rotulo) + '</div>' +
          '<div class="valor" style="font-size:1.4rem;font-weight:700">' + esc(card.fmt(Number(valorAtual) || 0)) + '</div>' +
          variacaoHtml(valorAtual, valorAnterior, card.menorMelhor) +
          '<div class="texto-menor">período anterior: ' +
            (valorAnterior === undefined ? '—' : esc(card.fmt(Number(valorAnterior) || 0))) + '</div>' +
          '</div>';
      }).join('');

      var rankings = dados.rankings || atual.rankings || graficos.rankings || {};
      var rankProdutos = normalizarSerie(
        primeiro(rankings, ['produtos', 'topProdutos']) || primeiro(atual, ['topProdutos', 'rankingProdutos']) ||
        primeiro(graficos, ['vendasPorProduto', 'produtos']),
        ['produto', 'nome'], ['valor', 'total', 'quantidade']);
      var rankVendedores = normalizarSerie(
        primeiro(rankings, ['vendedores', 'topVendedores']) || primeiro(atual, ['topVendedores', 'rankingVendedores']),
        ['vendedor', 'nome'], ['valor', 'total', 'quantidade']);
      var rankMotivos = normalizarSerie(
        primeiro(rankings, ['motivosCancelamento', 'cancelamentos', 'motivos']) ||
        primeiro(atual, ['motivosCancelamento', 'rankingCancelamentos']),
        ['motivo', 'nome'], ['quantidade', 'qtd', 'valor', 'total']);
      rankProdutos.sort(function (a, b) { return b.valor - a.valor; });
      rankVendedores.sort(function (a, b) { return b.valor - a.valor; });
      rankMotivos.sort(function (a, b) { return b.valor - a.valor; });

      var fatMensal = normalizarSerie(graficos.faturamentoMensal, ['mes', 'rotulo'], ['valor', 'total', 'faturamento']);
      var porStatus = normalizarSerie(
        primeiro(graficos, ['pedidosPorStatus', 'porStatus', 'status']),
        ['status', 'nome'], ['quantidade', 'qtd', 'valor', 'total']);
      var vendasProduto = normalizarSerie(
        primeiro(graficos, ['vendasPorProduto', 'porProduto', 'produtos']),
        ['produto', 'nome'], ['valor', 'total', 'quantidade']);
      vendasProduto.sort(function (a, b) { return b.valor - a.valor; });

      areaConteudo.innerHTML =
        '<div class="metricas-grid">' + cards + '</div>' +
        graficoBarras('Faturamento mensal', fatMensal, fmtBRL) +
        graficoBarras('Pedidos por status', porStatus, function (v) { return fmtNum(v, 0); }) +
        graficoBarrasHorizontais('Vendas por produto', vendasProduto, fmtBRL) +
        '<div class="metricas-grid">' +
          tabelaRanking('Ranking de produtos', rankProdutos, 'Valor', fmtBRL) +
          tabelaRanking('Ranking de vendedores', rankVendedores, 'Valor', fmtBRL) +
          tabelaRanking('Motivos de cancelamento', rankMotivos, 'Qtd.', function (v) { return fmtNum(v, 0); }) +
        '</div>';
    }

    container.querySelector('#met-filtros').addEventListener('submit', function (ev) {
      ev.preventDefault();
      buscar();
    });
    Array.prototype.forEach.call(container.querySelectorAll('[data-dias]'), function (botao) {
      botao.addEventListener('click', function () {
        var dias = Number(botao.getAttribute('data-dias')) || 30;
        var fim = new Date();
        var inicio = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate() - (dias - 1));
        inpInicio.value = iso(inicio);
        inpFim.value = iso(fim);
        buscar();
      });
    });
    container.querySelector('#met-este-mes').addEventListener('click', function () {
      var agora = new Date();
      inpInicio.value = iso(new Date(agora.getFullYear(), agora.getMonth(), 1));
      inpFim.value = iso(agora);
      buscar();
    });

    buscar();
  }

  window.VDMetricas = { render: render };
})();
