/* ============================================================
   Vidraçaria — Código comum (catálogo, preços padrão, cálculo
   de orçamento, formatação e sessão)
   ------------------------------------------------------------
   Carregar DEPOIS de config.js e ANTES de api.js.
   JavaScript puro, sem bibliotecas. Tudo fica em window.VD.
   ============================================================ */
(function () {
  'use strict';

  var VD = window.VD = window.VD || {};

  /* ---------------- Catálogo ---------------- */

  // Limites de largura/altura em milímetros, por produto.
  VD.PRODUTOS = {
    vidro:   { nome: 'Vidro sob medida',   largMin: 50,  largMax: 3000, altMin: 50,   altMax: 3000 },
    porta:   { nome: 'Porta',              largMin: 500, largMax: 1200, altMin: 1800, altMax: 2400 },
    janela:  { nome: 'Janela',             largMin: 300, largMax: 3000, altMin: 300,  altMax: 2000 },
    box:     { nome: 'Box para banheiro',  largMin: 300, largMax: 2000, altMin: 1000, altMax: 2400 },
    espelho: { nome: 'Espelho',            largMin: 100, largMax: 3000, altMin: 100,  altMax: 3000 }
  };

  VD.TIPOS = {
    comum: 'Comum',
    temperado: 'Temperado',
    laminado: 'Laminado'
  };

  VD.ESPESSURAS = [4, 6, 8, 10];

  VD.CORES = {
    incolor: 'Incolor',
    verde: 'Verde',
    fume: 'Fumê',
    bronze: 'Bronze'
  };

  VD.ACABAMENTOS = {
    nenhum: 'Sem acabamento',
    lapidado: 'Lapidado',
    bisote: 'Bisotê'
  };

  VD.STATUS = ['Novo', 'Orçado', 'Aprovado', 'Em produção', 'Pronto',
               'Em instalação', 'Entregue', 'Cancelado'];

  VD.PERFIS = {
    administrador: 'Administrador',
    vendedor: 'Vendedor',
    producao: 'Produção',
    instalador: 'Instalador'
  };

  // Desconto máximo (%) que cada perfil pode conceder num pedido.
  VD.DESCONTO_MAX = {
    administrador: 30,
    vendedor: 10,
    producao: 0,
    instalador: 0
  };

  /* ---------------- Preços e ferragens padrão ---------------- */
  // São os valores iniciais; a loja pode alterá-los na tela de
  // produtos/preços (ficam salvos no servidor ou no banco demo).

  VD.PRECOS_PADRAO = {
    areaMinimaM2: 0.25,
    m2: {
      comum:     { 4: 160, 6: 210, 8: 280, 10: 360 },
      temperado: { 4: 280, 6: 340, 8: 430, 10: 540 },
      laminado:  { 4: 320, 6: 390, 8: 490, 10: 610 }
    },
    corMult: { incolor: 1, verde: 1.08, fume: 1.12, bronze: 1.15 },
    acabamentoMetro: { nenhum: 0, lapidado: 35, bisote: 90 },
    precoFuro: 25,
    instalacaoBase: 120,
    instalacaoM2: 60
  };

  VD.FERRAGENS_PADRAO = {
    vidro: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'botoes-fixacao', nome: 'Botões de fixação (par)', preco: 45 }
    ],
    porta: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'kit-porta-pivotante', nome: 'Kit porta pivotante', preco: 380 },
      { id: 'kit-porta-correr', nome: 'Kit porta de correr', preco: 520 },
      { id: 'puxador-inox', nome: 'Puxador inox', preco: 180 }
    ],
    janela: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'kit-janela-correr', nome: 'Kit janela de correr', preco: 240 },
      { id: 'kit-janela-maximar', nome: 'Kit janela maxim-ar', preco: 190 }
    ],
    box: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'kit-box-correr', nome: 'Kit box de correr', preco: 320 },
      { id: 'kit-box-abrir', nome: 'Kit box de abrir', preco: 290 }
    ],
    espelho: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'botoes-espelho', nome: 'Botões para espelho', preco: 35 },
      { id: 'moldura-aluminio', nome: 'Moldura de alumínio', preco: 140 }
    ]
  };

  /* ---------------- Utilidades ---------------- */

  // Arredonda para 2 casas decimais (centavos).
  VD.arred = function (v) {
    var n = Number(v) || 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  };

  // 1234.5 -> 'R$ 1.234,50'
  VD.fmtBRL = function (v) {
    var n = Number(v) || 0;
    var sinal = n < 0 ? '-' : '';
    var partes = Math.abs(VD.arred(n)).toFixed(2).split('.');
    partes[0] = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return sinal + 'R$ ' + partes[0] + ',' + partes[1];
  };

  function dois(n) { return (n < 10 ? '0' : '') + n; }

  // Aceita 'AAAA-MM-DD' ou ISO completo; devolve Date local ou null.
  function paraData(iso) {
    if (!iso) return null;
    var s = String(iso).trim();
    if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m && s.length === 10) {
      // Data simples: monta no fuso local para não "voltar um dia".
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  // '2026-12-16' ou ISO -> '16/12/2026'; vazio/inválido -> '—'
  VD.fmtData = function (iso) {
    var d = paraData(iso);
    if (!d) return '—';
    return dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear();
  };

  // ISO -> '16/12/2026 14:30'; vazio/inválido -> '—'
  VD.fmtDataHora = function (iso) {
    var d = paraData(iso);
    if (!d) return '—';
    return VD.fmtData(iso) + ' ' + dois(d.getHours()) + ':' + dois(d.getMinutes());
  };

  // Hoje em 'AAAA-MM-DD' (fuso local).
  VD.hojeISO = function () {
    var d = new Date();
    return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate());
  };

  // Soma n dias (pode ser negativo) a uma data ISO/AAAA-MM-DD.
  // Devolve 'AAAA-MM-DD'. Entrada vazia/inválida -> ''.
  VD.addDias = function (iso, n) {
    var d = paraData(iso);
    if (!d) return '';
    d.setDate(d.getDate() + (Number(n) || 0));
    return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate());
  };

  // Identificador único simples (não é para segurança).
  VD.uid = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  };

  // Mantém só os dígitos: '(11) 99999-9999' -> '11999999999'
  VD.soDigitos = function (s) {
    return String(s == null ? '' : s).replace(/\D/g, '');
  };

  // Escapa texto para inserir com segurança em HTML.
  VD.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  /* ---------------- Cálculo de orçamento ---------------- */

  function numero(v, padrao) {
    var n = Number(v);
    return isNaN(n) ? padrao : n;
  }

  // Aceita os nomes usuais dos campos do item.
  function larguraDe(item) {
    return numero(item.largura != null ? item.largura
      : item.larguraMm != null ? item.larguraMm : item.larg, NaN);
  }
  function alturaDe(item) {
    return numero(item.altura != null ? item.altura
      : item.alturaMm != null ? item.alturaMm : item.alt, NaN);
  }
  function quantidadeDe(item) {
    return numero(item.quantidade != null ? item.quantidade : item.qtd, 1);
  }
  function furosDe(item) {
    return numero(item.furos != null ? item.furos : item.qtdFuros, 0);
  }

  function precoFerragem(produto, ferragemId, ferragens) {
    var lista = (ferragens && ferragens[produto]) || [];
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].id === ferragemId) return numero(lista[i].preco, 0);
    }
    if (!ferragemId || ferragemId === 'nenhuma') return 0;
    throw new Error('Ferragem não encontrada para este produto: ' + ferragemId);
  }

  /**
   * Calcula um item do pedido.
   * item: {produto, tipo, espessura, cor, acabamento, largura, altura,
   *        quantidade, furos, ferragemId, instalacao}
   *        (largura/altura em mm; quantidade e furos opcionais)
   * precos/ferragens: opcionais; sem eles usa os padrões.
   * Lança Error em português se algo estiver fora dos limites.
   *
   * Retorna uma cópia do item enriquecida. Os valores por peça são
   * subtotalVidro, valorAcabamento, valorFerragens e valorInstalacao;
   * total e custo já multiplicam pela quantidade. Os campos
   * *Total/*Unitario são atalhos para a tela.
   */
  VD.calcularItem = function (item, precos, ferragens) {
    if (!item || typeof item !== 'object') {
      throw new Error('Item inválido.');
    }
    precos = precos || VD.PRECOS_PADRAO;
    ferragens = ferragens || VD.FERRAGENS_PADRAO;

    var produto = item.produto;
    var def = VD.PRODUTOS[produto];
    if (!def) throw new Error('Produto inválido: ' + (produto || '(vazio)'));

    var tipo = item.tipo || 'comum';
    if (!VD.TIPOS[tipo] || !precos.m2 || !precos.m2[tipo]) {
      throw new Error('Tipo de vidro inválido: ' + tipo);
    }
    var espessura = numero(item.espessura, NaN);
    if (VD.ESPESSURAS.indexOf(espessura) === -1 ||
        precos.m2[tipo][espessura] == null) {
      throw new Error('Espessura inválida: ' + item.espessura +
        'mm. Use ' + VD.ESPESSURAS.join(', ') + 'mm.');
    }
    var cor = item.cor || 'incolor';
    if (!VD.CORES[cor] || !precos.corMult || precos.corMult[cor] == null) {
      throw new Error('Cor inválida: ' + cor);
    }
    var acabamento = item.acabamento || 'nenhum';
    if (!VD.ACABAMENTOS[acabamento] || !precos.acabamentoMetro ||
        precos.acabamentoMetro[acabamento] == null) {
      throw new Error('Acabamento inválido: ' + acabamento);
    }

    var largura = larguraDe(item);
    var altura = alturaDe(item);
    if (isNaN(largura) || largura < def.largMin || largura > def.largMax) {
      throw new Error('Largura fora do limite para ' + def.nome + ': informe entre ' +
        def.largMin + 'mm e ' + def.largMax + 'mm.');
    }
    if (isNaN(altura) || altura < def.altMin || altura > def.altMax) {
      throw new Error('Altura fora do limite para ' + def.nome + ': informe entre ' +
        def.altMin + 'mm e ' + def.altMax + 'mm.');
    }

    var quantidade = quantidadeDe(item);
    if (isNaN(quantidade) || quantidade < 1 || Math.floor(quantidade) !== quantidade) {
      throw new Error('Quantidade inválida: informe um número inteiro a partir de 1.');
    }
    var furos = furosDe(item);
    if (isNaN(furos) || furos < 0 || Math.floor(furos) !== furos) {
      throw new Error('Quantidade de furos inválida: informe 0 ou mais.');
    }

    var ferragemId = item.ferragemId || 'nenhuma';
    var instalacao = !!item.instalacao;

    var areaReal = (largura / 1000) * (altura / 1000);
    var areaMinima = numero(precos.areaMinimaM2, 0.25);
    var areaCobrada = Math.max(areaReal, areaMinima);
    var precoM2 = precos.m2[tipo][espessura] * precos.corMult[cor];

    var vidro = areaCobrada * precoM2;
    var perimetro = 2 * (largura + altura) / 1000; // em metros
    var valorAcabamento = perimetro * precos.acabamentoMetro[acabamento] +
      furos * numero(precos.precoFuro, 0);
    var valorFerragens = precoFerragem(produto, ferragemId, ferragens);
    var valorInstalacao = instalacao
      ? numero(precos.instalacaoBase, 0) + numero(precos.instalacaoM2, 0) * areaCobrada
      : 0;

    var peca = vidro + valorAcabamento + valorFerragens + valorInstalacao;
    var custoPeca = 0.55 * (vidro + valorAcabamento) +
      0.6 * valorFerragens + 0.7 * valorInstalacao;

    var resultado = {};
    for (var chave in item) {
      if (Object.prototype.hasOwnProperty.call(item, chave)) resultado[chave] = item[chave];
    }
    resultado.produto = produto;
    resultado.tipo = tipo;
    resultado.espessura = espessura;
    resultado.cor = cor;
    resultado.acabamento = acabamento;
    resultado.largura = largura;
    resultado.altura = altura;
    resultado.quantidade = quantidade;
    resultado.furos = furos;
    resultado.ferragemId = ferragemId;
    resultado.instalacao = instalacao;

    resultado.areaReal = Math.round(areaReal * 10000) / 10000;
    resultado.areaCobrada = Math.round(areaCobrada * 10000) / 10000;
    resultado.areaRealTotal = Math.round(areaReal * quantidade * 10000) / 10000;
    resultado.areaCobradaTotal = Math.round(areaCobrada * quantidade * 10000) / 10000;
    resultado.precoM2 = VD.arred(precoM2);
    resultado.subtotalVidro = VD.arred(vidro);
    resultado.valorAcabamento = VD.arred(valorAcabamento);
    resultado.valorFerragens = VD.arred(valorFerragens);
    resultado.valorInstalacao = VD.arred(valorInstalacao);
    resultado.subtotalVidroTotal = VD.arred(vidro * quantidade);
    resultado.valorAcabamentoTotal = VD.arred(valorAcabamento * quantidade);
    resultado.valorFerragensTotal = VD.arred(valorFerragens * quantidade);
    resultado.valorInstalacaoTotal = VD.arred(valorInstalacao * quantidade);
    resultado.totalUnitario = VD.arred(peca);
    resultado.custoUnitario = VD.arred(custoPeca);
    resultado.total = VD.arred(peca * quantidade);
    resultado.custo = VD.arred(custoPeca * quantidade);
    return resultado;
  };

  /**
   * Calcula o pedido inteiro.
   * Retorna {itensCalculados, subtotal, descontoValor, total,
   *          custoTotal, m2Total}.
   * m2Total é a área real (sem área mínima) somando as quantidades.
   */
  VD.calcularPedido = function (itens, descontoPct, precos, ferragens) {
    if (!Array.isArray(itens) || itens.length === 0) {
      throw new Error('Informe pelo menos um item no pedido.');
    }
    var pct = numero(descontoPct, 0);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      throw new Error('Desconto inválido: informe entre 0% e 100%.');
    }
    var itensCalculados = itens.map(function (item) {
      return VD.calcularItem(item, precos, ferragens);
    });
    var subtotal = 0, custoTotal = 0, m2Total = 0;
    itensCalculados.forEach(function (item) {
      subtotal += item.total;
      custoTotal += item.custo;
      m2Total += item.areaReal * item.quantidade;
    });
    var descontoValor = subtotal * pct / 100;
    return {
      itensCalculados: itensCalculados,
      subtotal: VD.arred(subtotal),
      descontoValor: VD.arred(descontoValor),
      total: VD.arred(subtotal - descontoValor),
      custoTotal: VD.arred(custoTotal),
      m2Total: Math.round(m2Total * 10000) / 10000
    };
  };

  // Texto curto do item, ex.:
  // 'Box para banheiro temperado 8mm incolor 1200×1900mm'
  VD.descricaoItem = function (item) {
    if (!item) return '';
    var def = VD.PRODUTOS[item.produto];
    var partes = [def ? def.nome : (item.produto || 'Vidro')];
    if (item.tipo && VD.TIPOS[item.tipo]) partes.push(VD.TIPOS[item.tipo].toLowerCase());
    if (item.espessura) partes.push(item.espessura + 'mm');
    if (item.cor && VD.CORES[item.cor]) partes.push(VD.CORES[item.cor].toLowerCase());
    var largura = larguraDe(item);
    var altura = alturaDe(item);
    if (!isNaN(largura) && !isNaN(altura)) {
      partes.push(largura + '×' + altura + 'mm');
    }
    return partes.join(' ');
  };

  /* ---------------- Sessão ---------------- */
  // Guardada no sessionStorage (some ao fechar a aba):
  // {token, usuario: {nome, email, perfil}}

  var CHAVE_SESSAO = 'vd_sessao';

  VD.sessao = {
    get: function () {
      try {
        var bruto = sessionStorage.getItem(CHAVE_SESSAO);
        if (!bruto) return null;
        var sessao = JSON.parse(bruto);
        return (sessao && sessao.token && sessao.usuario) ? sessao : null;
      } catch (e) {
        return null;
      }
    },
    set: function (sessao) {
      try {
        sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
      } catch (e) { /* armazenamento indisponível: segue sem persistir */ }
    },
    limpar: function () {
      try {
        sessionStorage.removeItem(CHAVE_SESSAO);
      } catch (e) { /* idem */ }
    }
  };
})();
