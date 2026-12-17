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
    espelho: { nome: 'Espelho',            largMin: 100, largMax: 3000, altMin: 100,  altMax: 3000 },
    'porta-correr': { nome: 'Porta de correr 2 folhas', largMin: 600, largMax: 4000, altMin: 1800, altMax: 2600 },
    'porta-correr-1f': { nome: 'Porta de correr 1 folha', largMin: 500, largMax: 1500, altMin: 1800, altMax: 2600 },
    'porta-pivotante': { nome: 'Porta pivotante', largMin: 500, largMax: 1200, altMin: 1800, altMax: 2600 },
    'janela-2f': { nome: 'Janela 2 folhas', largMin: 300, largMax: 3000, altMin: 300, altMax: 2000 },
    'janela-4f': { nome: 'Janela 4 folhas', largMin: 600, largMax: 4000, altMin: 300, altMax: 2000 },
    'light-holder': { nome: 'Sistema Light Holder 3 folhas', largMin: 900, largMax: 4000, altMin: 1800, altMax: 2600 },
    basculante: { nome: 'Basculante / fixo com presilhas', largMin: 200, largMax: 2000, altMin: 200, altMax: 2000 },
    'box-pia': { nome: 'Box-pia de correr', largMin: 300, largMax: 2400, altMin: 300, altMax: 1400 },
    fixo:    { nome: 'Vidro fixo',         largMin: 50,  largMax: 4000, altMin: 50,   altMax: 3000 }
  };

  // Descontos padrão vão -> peça (mm), editáveis por item em
  // item.descontos {transpasse, descontoAltura, descontoLargura}.
  // São sugestões iniciais a partir dos projetos reais; a loja
  // deve confirmar a regra de cada produto.
  // Regras observadas nas folhas reais (vão -> peça, mm):
  // móvel altura-20; fixo janela -60, fixo box -55; pivotante
  // altura-15/largura-10; fixo/basculante com presilhas -10/-10
  // (com perfil U: -25/-25); porta correr 1F de obra: +50/+50
  // (avulsa "padrão": peça = vão, item.padrao); Light Holder -60.
  VD.DESCONTOS_PADRAO = {
    'porta-correr': { transpasse: -16, descontoAltura: 15, descontoLargura: 0 },
    'porta-correr-1f': { transpasse: 0, descontoAltura: 0, descontoLargura: 0, acrescimo: 50 },
    'porta-pivotante': { transpasse: 0, descontoAltura: 15, descontoLargura: 10 },
    porta:          { transpasse: 0,  descontoAltura: 15, descontoLargura: 10 },
    box:            { transpasse: 50, descontoAlturaMovel: 20, descontoAlturaFixo: 55, diferencaLargura: 50 },
    'box-pia':      { transpasse: 30, descontoAltura: 30,  descontoLargura: 0 },
    janela:         { transpasse: 51, descontoAlturaMovel: 20, descontoAlturaFixo: 60, diferencaLargura: 50 },
    'janela-2f':    { transpasse: 51, descontoAlturaMovel: 20, descontoAlturaFixo: 60, diferencaLargura: 50 },
    'janela-4f':    { transpasse: 0,  descontoAlturaMovel: 20, descontoAlturaFixo: 60 },
    'light-holder': { transpasse: 30, descontoAltura: 60, descontoLargura: 0 },
    basculante:     { transpasse: 0,  descontoAltura: 10, descontoLargura: 10 },
    espelho:        { transpasse: 0,  descontoAltura: 0,   descontoLargura: 0 },
    vidro:          { transpasse: 0,  descontoAltura: 0,   descontoLargura: 0 },
    fixo:           { transpasse: 0,  descontoAltura: 10,  descontoLargura: 10 }
  };

  VD.CORES_PERFIL = { PT: 'Preto', BR: 'Branco', CR: 'Cromado', INOX: 'Inox', FOSCO: 'Fosco' };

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

  // Peso do vidro: kg por m² para cada mm de espessura (densidade do vidro).
  VD.PESO_KG_M2_MM = 2.5;

  VD.PRECOS_PADRAO = {
    // Nas folhas reais não há metragem mínima aparente; 0 = sem mínimo (configurável).
    areaMinimaM2: 0,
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
    'porta-correr': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-porta-correr', nome: 'Kit porta de correr', preco: 520 }
    ],
    'box-pia': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-box-pia', nome: 'Kit box-pia de correr', preco: 260 }
    ],
    fixo: [
      { id: 'nenhuma', nome: 'Sem ferragens', preco: 0 },
      { id: 'botoes-fixacao', nome: 'Botões de fixação (par)', preco: 45 }
    ],
    'porta-correr-1f': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-porta-correr', nome: 'Kit porta de correr', preco: 520 }
    ],
    'porta-pivotante': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-porta-pivotante', nome: 'Kit porta pivotante', preco: 380 }
    ],
    'janela-2f': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-janela-correr', nome: 'Kit janela de correr', preco: 240 }
    ],
    'janela-4f': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-janela-correr', nome: 'Kit janela de correr', preco: 240 }
    ],
    'light-holder': [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-light-holder', nome: 'Kit Light Holder', preco: 650 }
    ],
    basculante: [
      { id: 'nenhuma', nome: 'Sem ferragens (só codificadas)', preco: 0 },
      { id: 'kit-basculante', nome: 'Kit basculante/presilhas', preco: 120 }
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

    // Peças reais do conjunto (projetos da loja): item.pecas explícitas
    // ou derivadas do vão/produto. A metragem é a soma das peças.
    var pecas = VD.gerarPecas(item);
    var areaReal = 0, perimetro = 0, numPecas = 0, furosPecas = 0;
    pecas.forEach(function (peca) {
      areaReal += (peca.largura / 1000) * (peca.altura / 1000) * peca.quantidade;
      perimetro += 2 * (peca.largura + peca.altura) / 1000 * peca.quantidade;
      numPecas += peca.quantidade;
      (peca.furos || []).forEach(function (f) { furosPecas += numero(f.quantidade, 2); });
    });
    if (furosPecas > 0 && !item.furos && !item.qtdFuros) furos = furosPecas;
    // Metragem faturável das folhas reais: cada dimensão da peça é
    // arredondada PARA CIMA ao múltiplo de 50mm antes de multiplicar.
    var metragemUnit = VD.metragemPecas(pecas);
    var areaMinima = numero(precos.areaMinimaM2, 0);
    var areaCobrada = Math.max(metragemUnit, areaMinima * Math.max(numPecas, 1));
    var precoM2 = precos.m2[tipo][espessura] * precos.corMult[cor];

    var vidro = areaCobrada * precoM2;
    var valorAcabamento = perimetro * precos.acabamentoMetro[acabamento] +
      furos * numero(precos.precoFuro, 0);
    var catalogo = (ferragens && ferragens.codificadas) || VD.CATALOGO_FERRAGENS;
    var codificadas = VD.precificarCodificadas(item, catalogo);
    var valorFerragens = precoFerragem(produto, ferragemId, ferragens) + codificadas.total;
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
    resultado.pecas = pecas;
    resultado.vao = item.vao && item.vao.largura ? { largura: numero(item.vao.largura, largura), altura: numero(item.vao.altura, altura) } : { largura: largura, altura: altura };
    resultado.metragem = Math.round(metragemUnit * quantidade * 1000) / 1000;
    // Peso aproximado do vidro: 2,5 kg por m² para cada mm de espessura,
    // sobre a área real das peças (sem ferragens/perfis).
    resultado.pesoKgUnitario = Math.round(areaReal * espessura * VD.PESO_KG_M2_MM * 10) / 10;
    resultado.pesoKg = Math.round(areaReal * espessura * VD.PESO_KG_M2_MM * quantidade * 10) / 10;
    resultado.numPecas = numPecas * quantidade;
    resultado.ferragensCodificadas = codificadas.linhas;
    resultado.itensAvulsos = codificadas.avulsos;
    resultado.projeto = item.projeto || null;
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
   * m2Total é a metragem faturável somando os itens.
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
      m2Total += item.metragem; // metragem faturável (dimensões arredondadas a 50mm)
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

  /**
   * Duas opções de preço para o mesmo item, a partir da tabela vigente:
   *  - Econômica: vidro incolor, acabamento como escolhido;
   *  - Premium: vidro fumê (mantém fumê/bronze se já escolhido) e
   *    acabamento lapidado.
   * Só mudam cor/acabamento — medidas, peças, ferragens e instalação
   * são as mesmas, então a opção escolhida entra no carrinho/pedido
   * pelos campos que já existem. Retorna [{id, nome, descricao, item,
   * calculado}] com o item já calculado.
   */
  VD.opcoesItem = function (item, precos, ferragens) {
    function variante(cor, acabamento) {
      var copia = {};
      for (var k in item) {
        if (Object.prototype.hasOwnProperty.call(item, k)) copia[k] = item[k];
      }
      copia.cor = cor;
      copia.acabamento = acabamento;
      return copia;
    }
    var corPremium = (item.cor === 'fume' || item.cor === 'bronze') ? item.cor : 'fume';
    var economica = variante('incolor', item.acabamento || 'nenhum');
    var premium = variante(corPremium, 'lapidado');
    return [
      { id: 'economica', nome: 'Econômica', descricao: 'Vidro incolor',
        item: economica, calculado: VD.calcularItem(economica, precos, ferragens) },
      { id: 'premium', nome: 'Premium',
        descricao: 'Vidro ' + VD.CORES[corPremium].toLowerCase() + ' + lapidado',
        item: premium, calculado: VD.calcularItem(premium, precos, ferragens) }
    ];
  };

  /**
   * Simulação de pagamento sobre um total:
   *  - Pix com desconto percentual (padrão 5%);
   *  - parcelamento de 1x até parcelasMax (padrão 12) sem juros —
   *    a loja confirma as condições finais no fechamento.
   */
  VD.simularPagamento = function (total, descontoPixPct, parcelasMax) {
    var valor = Math.max(0, numero(total, 0));
    var pct = numero(descontoPixPct, 5);
    if (isNaN(pct) || pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    var max = Math.floor(numero(parcelasMax, 12));
    if (isNaN(max) || max < 1) max = 12;
    if (max > 12) max = 12;
    var parcelas = [];
    for (var n = 1; n <= max; n++) {
      parcelas.push({ n: n, valorParcela: VD.arred(valor / n), total: VD.arred(valor) });
    }
    return {
      total: VD.arred(valor),
      pix: { descontoPct: pct, valor: VD.arred(valor * (1 - pct / 100)),
             economia: VD.arred(valor * pct / 100) },
      parcelas: parcelas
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

  /* ---------------- Catálogo codificado (perfis/ferragens) ---------------- */
  // Extraído dos orçamentos/projetos reais da loja; preços de exemplo
  // editáveis no painel (produtos/preços). Sufixo -PT = preto.
  VD.CATALOGO_FERRAGENS = [
    { codigo: 'AG-109-PT', descricao: 'PERFIL U 14X20MM PRETO INTERMEDIARIO', categoria: 'Perfil', cor: 'Preto', unidade: 'UN', preco: 36.96 },
    { codigo: 'TQ-21A-PT', descricao: 'TRILHO VEDAÇÃO P/1126DCP/1125-LT', categoria: 'Trilho', cor: 'Preto', unidade: 'UN', preco: 83.50 },
    { codigo: 'HE-3530-PT', descricao: 'FECH P/PORTA DE CORRER PRETO', categoria: 'Ferragem', cor: 'Preto', unidade: 'UN', preco: 57.54, codigoDesenho: '3530' },
    { codigo: 'HE-3230-PT', descricao: 'ESPELHO FECH. VID./ALV C/APAR - PRETO', categoria: 'Ferragem', cor: 'Preto', unidade: 'UN', preco: 9.33 },
    { codigo: 'GMF-FX.ESP', descricao: 'FIXA ESPELHO GMF', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 16.35 },
    { codigo: 'FIT-210-PT', descricao: 'ESCOVA VEDAÇÃO 5X7MM PRETO', categoria: 'Vedação', cor: 'Preto', unidade: 'UN', preco: 25.50 },
    { codigo: 'AG-035-PT', descricao: 'TRILHO SIMPLES UNICO PRETO', categoria: 'Trilho', cor: 'Preto', unidade: 'UN', preco: 126.84 },
    { codigo: 'AG-080-PT', descricao: 'MÃO AMIGA 8MM LIGHT HOLDER PRETO', categoria: 'Ferragem', cor: 'Preto', unidade: 'UN', preco: 142.64 },
    { codigo: 'TQ-50-A-PT', descricao: 'LEITO P/VIDRO 8MM PRETO', categoria: 'Perfil', cor: 'Preto', unidade: 'UN', preco: 348.00 },
    { codigo: 'GT-TAPE-PT', descricao: 'TAMPA P/LEITO PRETO', categoria: 'Perfil', cor: 'Preto', unidade: 'UN', preco: 1.76 },
    { codigo: 'AG-21-PT', descricao: 'TRILHO P/1126DCPS/RECORTE PRETO', categoria: 'Trilho', cor: 'Preto', unidade: 'UN', preco: 48.72 },
    // Códigos que aparecem nos desenhos técnicos (preço a confirmar na loja)
    { codigo: '1101', descricao: 'Pivô/dobradiça superior pivotante (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1101' },
    { codigo: '1103', descricao: 'Pivô/dobradiça inferior pivotante (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1103' },
    { codigo: '1123', descricao: 'Presilha/suporte de fixo (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1123' },
    { codigo: '1125', descricao: 'Roldana de folha móvel (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1125' },
    { codigo: '1335', descricao: 'Presilha lateral (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1335' },
    { codigo: '1523', descricao: 'Presilha/fecho superior (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1523' },
    { codigo: '1629', descricao: 'Furo p/ puxador/botão (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1629' },
    { codigo: '3530', descricao: 'Fecho/fechadura porta de correr (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 57.54, codigoDesenho: '3530' },
    { codigo: '1570', descricao: 'Fecho/fechadura janela 4F central (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1570' },
    { codigo: '1571', descricao: 'Fecho/fechadura janela 2F (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1571' },
    { codigo: '1520', descricao: 'Fechadura porta pivotante (desenho)', categoria: 'Ferragem', cor: '', unidade: 'UN', preco: 0, codigoDesenho: '1520' },
    { codigo: 'U1108', descricao: 'Perfil U 1108 (par U1108/U1109)', categoria: 'Perfil', cor: '', unidade: 'UN', preco: 0, codigoDesenho: 'U1108' },
    { codigo: 'U1109', descricao: 'Perfil U 1109 (par U1108/U1109)', categoria: 'Perfil', cor: '', unidade: 'UN', preco: 0, codigoDesenho: 'U1109' }
  ];

  VD.buscarCodificada = function (codigo, catalogo) {
    var lista = catalogo || VD.CATALOGO_FERRAGENS;
    var alvo = String(codigo || '').trim().toUpperCase();
    for (var i = 0; i < lista.length; i++) {
      if (String(lista[i].codigo).toUpperCase() === alvo) return lista[i];
    }
    return null;
  };

  // Precifica ferragens codificadas + itens avulsos do item.
  // Código conhecido: preço vem do catálogo (cliente não dita preço).
  // Avulso sem código de catálogo: usa descricao/precoUnitario informados
  // (só a loja lança avulso no painel; o servidor valida o perfil).
  VD.precificarCodificadas = function (item, catalogo) {
    var linhas = [], avulsos = [], total = 0;
    function processar(lista, destino) {
      (lista || []).forEach(function (linha) {
        if (!linha) return;
        var qtd = numero(linha.quantidade != null ? linha.quantidade : linha.qtd, 1);
        if (isNaN(qtd) || qtd <= 0) throw new Error('Quantidade inválida em ferragem/item codificado.');
        var cat = linha.codigo ? VD.buscarCodificada(linha.codigo, catalogo) : null;
        if (linha.codigo && !cat && destino === linhas) {
          throw new Error('Código de ferragem não encontrado no catálogo: ' + linha.codigo);
        }
        var unit = cat ? numero(cat.preco, 0) : numero(linha.precoUnitario, 0);
        var registro = {
          codigo: cat ? cat.codigo : String(linha.codigo || ''),
          descricao: cat ? cat.descricao : String(linha.descricao || ''),
          categoria: cat ? (cat.categoria || '') : String(linha.categoria || ''),
          cor: cat ? (cat.cor || '') : String(linha.cor || ''),
          unidade: cat ? (cat.unidade || 'UN') : String(linha.unidade || 'UN'),
          tamanho: linha.tamanho != null ? linha.tamanho : 0,
          m2: numero(linha.m2, 0),
          quantidade: qtd,
          precoUnitario: VD.arred(unit),
          total: VD.arred(unit * qtd),
          posicao: linha.posicao || ''
        };
        destino.push(registro);
        total += registro.total;
      });
    }
    processar(item.ferragensCodificadas, linhas);
    // Ferragens desenhadas nas peças também entram no orçamento.
    (item.pecas || []).forEach(function (peca) {
      var lista = (peca.ferragens || []).map(function (f) {
        return { codigo: f.codigo, quantidade: numero(f.quantidade, 1) * numero(peca.quantidade, 1), posicao: f.posicao || '' };
      });
      processar(lista, linhas);
    });
    processar(item.itensAvulsos, avulsos);
    return { linhas: linhas, avulsos: avulsos, total: VD.arred(total) };
  };

  /* ---------------- Peças do conjunto ---------------- */
  // item.pecas explícitas têm prioridade. Sem elas, deriva do vão
  // (item.vao ou largura/altura) com os descontos do produto.
  VD.gerarPecas = function (item) {
    if (Array.isArray(item.pecas) && item.pecas.length) {
      return item.pecas.map(function (peca) {
        var larg = numero(peca.largura, NaN), alt = numero(peca.altura, NaN);
        var qtd = numero(peca.quantidade != null ? peca.quantidade : peca.qtd, 1);
        if (isNaN(larg) || larg <= 0 || isNaN(alt) || alt <= 0) {
          throw new Error('Peça com medida inválida: informe largura e altura em mm.');
        }
        if (isNaN(qtd) || qtd < 1 || Math.floor(qtd) !== qtd) {
          throw new Error('Quantidade da peça inválida.');
        }
        return {
          largura: Math.round(larg), altura: Math.round(alt), quantidade: qtd,
          tipoFolha: peca.tipoFolha || '', forma: peca.forma || '',
          ferragens: peca.ferragens || [], furos: peca.furos || [],
          recortes: peca.recortes || [], observacao: peca.observacao || ''
        };
      });
    }
    var vaoL = numero(item.vao && item.vao.largura, larguraDe(item));
    var vaoA = numero(item.vao && item.vao.altura, alturaDe(item));
    var padrao = VD.DESCONTOS_PADRAO[item.produto] || {};
    function d(chave, def) {
      if (item.descontos && item.descontos[chave] != null) return numero(item.descontos[chave], def);
      return padrao[chave] != null ? padrao[chave] : def;
    }
    function peca(larg, alt, tipoFolha) {
      return { largura: Math.round(larg), altura: Math.round(alt), quantidade: 1,
               tipoFolha: tipoFolha || '', ferragens: [], furos: [], recortes: [] };
    }
    var prod = item.produto;
    // Janela 4F: fixos nas laterais, móveis no centro, larguras iguais.
    if (prod === 'janela-4f') {
      var larg4 = (vaoL + d('transpasse', 0)) / 4;
      return [peca(larg4, vaoA - d('descontoAlturaFixo', 60), 'fixo'),
              peca(larg4, vaoA - d('descontoAlturaMovel', 20), 'movel'),
              peca(larg4, vaoA - d('descontoAlturaMovel', 20), 'movel'),
              peca(larg4, vaoA - d('descontoAlturaFixo', 60), 'fixo')];
    }
    // Light Holder 3F: laterais maiores, central 120mm menor.
    if (prod === 'light-holder') {
      var lateral = (vaoL + d('transpasse', 30) + 120) / 3;
      var altLH = vaoA - d('descontoAltura', 60);
      return [peca(lateral, altLH, 'movel'), peca(lateral - 120, altLH, 'fixo'),
              peca(lateral, altLH, 'movel')];
    }
    // Móvel + fixo (janela 2F / box): móvel mais larga que o fixo.
    if (prod === 'janela' || prod === 'janela-2f' || prod === 'box') {
      var soma = vaoL + d('transpasse', 0), dif = d('diferencaLargura', 50);
      return [peca((soma + dif) / 2, vaoA - d('descontoAlturaMovel', 20), 'movel'),
              peca((soma - dif) / 2, vaoA - d('descontoAlturaFixo', 60), 'fixo')];
    }
    // Duas folhas iguais (porta correr 2F / box-pia).
    if (prod === 'porta-correr' || prod === 'box-pia') {
      var largFolha = (vaoL - d('descontoLargura', 0) + d('transpasse', 0)) / 2;
      var altFolha = vaoA - d('descontoAltura', 0);
      return [peca(largFolha, altFolha, 'movel'), peca(largFolha, altFolha, 'movel')];
    }
    // Porta correr 1F: obra +50/+50; avulsa padrão peça = vão.
    if (prod === 'porta-correr-1f') {
      var acrescimo = item.padrao ? 0 : d('acrescimo', 50);
      return [peca(vaoL + acrescimo, vaoA + acrescimo, 'movel')];
    }
    // Peça única; com perfil U o desconto é 25/25.
    var descA = item.perfilU ? 25 : d('descontoAltura', 0);
    var descL = item.perfilU ? 25 : d('descontoLargura', 0);
    return [peca(vaoL - descL, vaoA - descA, '')];
  };

  // Metragem faturável: dimensão de cada peça arredondada para cima
  // ao múltiplo de 50mm (regra confirmada nas folhas reais).
  VD.metragemPecas = function (pecas) {
    function teto50(mm) { return Math.ceil(mm / 50) * 50; }
    // Arredondamento por peça (3 casas; nos ,0005, para o par —
    // é o que reproduz as metragens das folhas reais).
    function arred3(v) {
      var escalado = v * 1000, piso = Math.floor(escalado), resto = escalado - piso;
      var r = resto > 0.500001 ? piso + 1
        : resto < 0.499999 ? piso : (piso % 2 === 0 ? piso : piso + 1);
      return r / 1000;
    }
    var soma = (pecas || []).reduce(function (s, p) {
      return s + arred3((teto50(p.largura) / 1000) * (teto50(p.altura) / 1000) * numero(p.quantidade, 1));
    }, 0);
    return Math.round(soma * 1000) / 1000;
  };

  VD.tituloMaterial = function (item) {
    var cor = (VD.CORES[item.cor] || 'Incolor').toUpperCase();
    var tipo = (VD.TIPOS[item.tipo] || '').toUpperCase();
    var esp = item.espessura ? ('0' + item.espessura).slice(-2) + 'MM' : '';
    return ('VIDRO ' + cor + ' ' + esp + ' ' + tipo + (item.padrao ? ' PADRAO' : '')).replace(/\s+/g, ' ').trim();
  };

  VD.fmtMetragem = function (v) {
    return (Math.round((Number(v) || 0) * 1000) / 1000).toFixed(3).replace('.', ',');
  };

  /* ---------------- Desenho técnico (padrão da folha de projeto) ---------------- */
  // Peças lado a lado em proporção, medidas em vermelho, Xqtd,
  // códigos de ferragem, furos e recortes. Retorna string SVG.
  VD.svgTecnico = function (item, opcoes) {
    opcoes = opcoes || {};
    var pecas;
    try { pecas = VD.gerarPecas(item); } catch (e) { pecas = [{ largura: larguraDe(item) || 1000, altura: alturaDe(item) || 1000, quantidade: 1, ferragens: [], furos: [], recortes: [] }]; }
    var W = opcoes.larguraPx || 640, H = opcoes.alturaPx || 420;
    var margem = 46;
    var totalLarg = pecas.reduce(function (s, p) { return s + p.largura; }, 0) || 1;
    var maxAlt = Math.max.apply(null, pecas.map(function (p) { return p.altura; })) || 1;
    var escala = Math.min((W - margem * 2) / totalLarg, (H - margem * 2) / maxAlt);
    var desenhoLarg = totalLarg * escala, desenhoAlt = maxAlt * escala;
    var x0 = (W - desenhoLarg) / 2, yBase = (H + desenhoAlt) / 2;
    var coresVidro = { incolor: '#eef6f8', verde: '#dff0e2', fume: '#d9dde2', bronze: '#f0e4d3' };
    var preench = coresVidro[item.cor] || coresVidro.incolor;
    var partes = ['<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Desenho técnico">'];
    // Perfil/trilho superior nos produtos de correr
    if (['porta-correr', 'porta-correr-1f', 'box', 'box-pia', 'janela', 'janela-2f', 'janela-4f', 'light-holder'].indexOf(item.produto) >= 0 && !item.semRoldanas) {
      partes.push('<rect x="' + (x0 - 6) + '" y="' + (yBase - desenhoAlt - 12) + '" width="' + (desenhoLarg + 12) + '" height="10" fill="#5b7a7a" stroke="#222"/>');
      partes.push('<rect x="' + (x0 - 6) + '" y="' + yBase + '" width="' + (desenhoLarg + 12) + '" height="6" fill="#5b7a7a" stroke="#222"/>');
    }
    var x = x0;
    pecas.forEach(function (peca) {
      var w = peca.largura * escala, h = peca.altura * escala, y = yBase - h;
      // Recorte no canto inferior direito vira polígono
      var rec = (peca.recortes || [])[0];
      if (rec) {
        var rw = Math.min(numero(rec.largura, 0) * escala, w / 2), rh = Math.min(numero(rec.altura, 0) * escala, h / 2);
        partes.push('<polygon points="' + x + ',' + y + ' ' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (yBase - rh) + ' ' + (x + w - rw) + ',' + (yBase - rh) + ' ' + (x + w - rw) + ',' + yBase + ' ' + x + ',' + yBase + '" fill="' + preench + '" stroke="#111" stroke-width="2.5"/>');
        partes.push('<text x="' + (x + w - rw / 2) + '" y="' + (yBase - rh - 4) + '" font-size="11" fill="#111" text-anchor="middle">' + VD.esc(rec.largura) + '×' + VD.esc(rec.altura) + '</text>');
      } else if (peca.forma === 'redonda') {
        partes.push('<ellipse cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" rx="' + (w / 2) + '" ry="' + (h / 2) + '" fill="' + preench + '" stroke="#111" stroke-width="2.5"/>');
      } else {
        partes.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + preench + '" stroke="#111" stroke-width="2.5"/>');
      }
      // Reflexo do vidro
      partes.push('<line x1="' + (x + w * 0.25) + '" y1="' + (y + h * 0.62) + '" x2="' + (x + w * 0.5) + '" y2="' + (y + h * 0.38) + '" stroke="#9db8c0" stroke-width="1.5"/>');
      partes.push('<line x1="' + (x + w * 0.3) + '" y1="' + (y + h * 0.68) + '" x2="' + (x + w * 0.52) + '" y2="' + (y + h * 0.46) + '" stroke="#b7ccd2" stroke-width="1.5"/>');
      // Medidas em vermelho + quantidade
      partes.push('<text x="' + (x + 8) + '" y="' + (y + h / 2) + '" font-size="19" font-weight="bold" fill="#d40000" transform="rotate(-90 ' + (x + 16) + ' ' + (y + h / 2) + ')" text-anchor="middle">' + peca.altura + '</text>');
      partes.push('<text x="' + (x + w / 2) + '" y="' + (yBase - 10) + '" font-size="19" font-weight="bold" fill="#d40000" text-anchor="middle">' + peca.largura + '</text>');
      partes.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2) + '" font-size="20" font-weight="bold" fill="#d40000" text-anchor="middle">X ' + peca.quantidade + '</text>');
      // Ferragens codificadas
      (peca.ferragens || []).forEach(function (f) {
        var pos = posicaoFerragem(f.posicao, x, y, w, h);
        partes.push('<rect x="' + (pos.x - 13) + '" y="' + (pos.y - 7) + '" width="26" height="14" fill="#b9b9b9" stroke="#111"/>');
        partes.push('<circle cx="' + pos.x + '" cy="' + pos.y + '" r="3" fill="#fff" stroke="#111"/>');
        partes.push('<text x="' + pos.x + '" y="' + (pos.y + (pos.y < y + h / 2 ? 24 : -12)) + '" font-size="12" fill="#111" text-anchor="middle">' + VD.esc(f.codigo) + '</text>');
      });
      // Furos (puxador/fecho): pares verticais
      (peca.furos || []).forEach(function (f) {
        var dist = numero(f.distancia, 300) * escala;
        var alturaFuro = numero(f.altura, 1050) * escala;
        var fx = x + w - 26, fy = yBase - alturaFuro;
        if (f.posicao === 'esquerda') fx = x + 26;
        partes.push('<circle cx="' + fx + '" cy="' + (fy - dist / 2) + '" r="4" fill="#fff" stroke="#111"/>');
        partes.push('<circle cx="' + fx + '" cy="' + (fy + dist / 2) + '" r="4" fill="#fff" stroke="#111"/>');
        partes.push('<text x="' + (fx - 8) + '" y="' + (fy - dist / 2 - 8) + '" font-size="11" fill="#111" text-anchor="end">Ø' + VD.esc(f.diametro || 12) + 'mm</text>');
        partes.push('<text x="' + (fx + 12) + '" y="' + fy + '" font-size="14" font-weight="bold" fill="#d40000">' + VD.esc(f.distancia || 300) + '</text>');
      });
      x += w;
    });
    if (item.semRoldanas) {
      partes.push('<text x="' + (W / 2) + '" y="24" font-size="17" font-weight="bold" fill="#111" text-anchor="middle">SEM ROLDANAS!!!</text>');
    }
    var rotulos = { 'janela-2f': 'Janela 2 F', 'janela-4f': 'Janela - 4F', box: 'BOX PADRÃO', 'light-holder': 'Sistema- Light Holder' };
    if (rotulos[item.produto]) {
      partes.push('<text x="' + (W / 2) + '" y="' + (H - 8) + '" font-size="15" font-weight="bold" fill="#111" text-anchor="middle">' + rotulos[item.produto] + '</text>');
    }
    var vao = item.vao && item.vao.largura ? item.vao : { largura: larguraDe(item), altura: alturaDe(item) };
    if (vao.largura && vao.altura) {
      // Na folha real o vão é Altura x Largura.
      partes.push('<text x="8" y="' + (H - 8) + '" font-size="14" font-weight="bold" fill="#111">Vão: ' + vao.altura + ' x ' + vao.largura + '</text>');
    }
    partes.push('</svg>');
    return partes.join('');
  };

  function posicaoFerragem(posicao, x, y, w, h) {
    var mapa = {
      'topo-esquerda': [x + 26, y + 14], 'topo-direita': [x + w - 26, y + 14],
      'topo-centro': [x + w / 2, y + 14],
      'base-esquerda': [x + 26, y + h - 14], 'base-direita': [x + w - 26, y + h - 14],
      'base-centro': [x + w / 2, y + h - 14],
      'esquerda': [x + 14, y + h / 2], 'direita': [x + w - 14, y + h / 2],
      'centro': [x + w / 2, y + h / 2]
    };
    var p = mapa[posicao] || mapa.centro;
    return { x: p[0], y: p[1] };
  }

  /* ---------------- Documentos imprimíveis ---------------- */
  function lojaConfig() {
    var cfg = window.VD_CONFIG || {};
    return {
      nome: cfg.LOJA_NOME || 'Amazon Vidros e Alumínios Eireli',
      fantasia: cfg.LOJA_FANTASIA || 'Amazon Glass',
      endereco: cfg.LOJA_ENDERECO || '',
      whatsapp: cfg.LOJA_WHATSAPP || '',
      telefone: cfg.LOJA_TELEFONE || ''
    };
  }

  // Folha de projeto técnico (padrão das folhas reais da loja).
  VD.htmlFolhaProjeto = function (pedido, item) {
    pedido = pedido || {}; item = item || {};
    var proj = {};
    [pedido.projeto || {}, item.projeto || {}].forEach(function (fonte) {
      Object.keys(fonte).forEach(function (k) { if (fonte[k] !== '' && fonte[k] != null) proj[k] = fonte[k]; });
    });
    var cliente = pedido.cliente || {};
    var pecas = VD.gerarPecas(item);
    var metragem = item.metragem != null ? item.metragem
      : VD.metragemPecas(pecas) * numero(item.quantidade, 1);
    var numPecas = item.numPecas ? item.numPecas
      : pecas.reduce(function (s, p) { return s + p.quantidade; }, 0) * numero(item.quantidade, 1);
    function cel(rotulo, valor) {
      return '<td class="fp-cel"><span class="fp-rot">' + rotulo + '</span><span class="fp-val">' + VD.esc(valor || '') + '</span></td>';
    }
    var linhasPecas = pecas.map(function (p) {
      return '<tr><td>' + p.quantidade + '</td><td>' + p.largura + '</td><td>' + p.altura + '</td></tr>';
    }).join('');
    return '<section class="folha-projeto">' +
      '<table class="fp-grade"><tr>' +
      cel('DATA DE ENTREGA', proj.dataEntrega ? VD.fmtData(proj.dataEntrega) : (pedido.prazoEntrega ? VD.fmtData(pedido.prazoEntrega) : '')) +
      cel('Nº PROJETO', proj.numeroProjeto) + cel('CÓDIGO', proj.codigo) + cel('PAGAMENTO', proj.pagamento) +
      '</tr><tr>' +
      cel('CLIENTE', cliente.nome) + cel('PEDIDO DO CLIENTE', proj.referencia || pedido.referenciaCliente) +
      cel('METRAGEM', VD.fmtMetragem(metragem)) + cel('PEÇAS', numPecas) + cel('Modelo', proj.modelo) +
      '</tr><tr>' +
      cel('IMPRESSO DESTE LADO', proj.impressoDesteLado ? 'X' : '') +
      cel('IMPRESSO OPOSTO', proj.impressoOposto ? 'X' : '') +
      cel('DATA DO PEDIDO', VD.fmtData(pedido.criadoEm || VD.hojeISO())) +
      cel('PROJETISTA', proj.projetista || pedido.projetista) +
      cel('PEDIDO', pedido.numero) + cel('Nº CLIENTE', proj.numeroCliente || cliente.codigo) +
      '</tr></table>' +
      '<h2 class="fp-material">' + VD.esc(VD.tituloMaterial(item)) + '</h2>' +
      '<div class="fp-desenho">' + VD.svgTecnico(item, { larguraPx: 900, alturaPx: 560 }) + '</div>' +
      '<table class="fp-pecas"><thead><tr><th>QUANTIDADE</th><th>LARGURA</th><th>ALTURA</th></tr></thead>' +
      '<tbody>' + linhasPecas + '</tbody></table>' +
      '<div class="fp-obs"><strong>Observações:</strong> ' + VD.esc(proj.observacoes || item.obs || '') + '</div>' +
      '<div class="fp-vendedor"><strong>Vendedor(a):</strong> ' + VD.esc(proj.vendedor || pedido.vendedor || '') + '</div>' +
      '</section>';
  };

  // Linhas do orçamento no padrão Qtde/Cód/Descrição/M2/Unid/Tam/Unit/Total.
  VD.linhasOrcamento = function (pedido) {
    var linhas = [];
    (pedido.itens || []).forEach(function (item) {
      var qtd = numero(item.quantidade, 1);
      var vao = item.vao || { largura: item.largura, altura: item.altura };
      linhas.push({
        quantidade: qtd,
        codigo: item.codigoProduto || ('VD-' + String(item.produto || '').toUpperCase()),
        descricao: (VD.descricaoItem(item) + ' — vão ' + vao.altura + 'x' + vao.largura + ' (AxL)').toUpperCase(),
        m2: item.metragem != null ? item.metragem : numero(item.areaRealTotal, 0),
        unidade: 'UN', tamanho: 0,
        precoUnitario: VD.arred(numero(item.total, 0) / qtd -
          ((item.ferragensCodificadas || []).concat(item.itensAvulsos || [])
            .reduce(function (s, l) { return s + numero(l.total, 0); }, 0))),
        total: VD.arred(numero(item.total, 0) -
          ((item.ferragensCodificadas || []).concat(item.itensAvulsos || [])
            .reduce(function (s, l) { return s + numero(l.total, 0); }, 0)) * qtd)
      });
      (item.ferragensCodificadas || []).concat(item.itensAvulsos || []).forEach(function (l) {
        linhas.push({
          quantidade: numero(l.quantidade, 1) * qtd, codigo: l.codigo,
          descricao: l.descricao, m2: numero(l.m2, 0), unidade: l.unidade || 'UN',
          tamanho: l.tamanho || 0, precoUnitario: numero(l.precoUnitario, 0),
          total: VD.arred(numero(l.total, 0) * qtd)
        });
      });
    });
    return linhas;
  };

  // Orçamento imprimível no padrão do documento da loja.
  VD.htmlOrcamento = function (pedido, opcoes) {
    opcoes = opcoes || {};
    var loja = lojaConfig();
    var cliente = pedido.cliente || {};
    var proj = pedido.projeto || {};
    var fin = pedido.financeiro || {};
    var listaLinhas = VD.linhasOrcamento(pedido);
    var totalQtde = listaLinhas.reduce(function (s, l) { return s + numero(l.quantidade, 0); }, 0);
    var m2Total = listaLinhas.reduce(function (s, l) { return s + numero(l.m2, 0); }, 0);
    var linhas = listaLinhas.map(function (l) {
      return '<tr><td>' + l.quantidade + '</td><td>' + VD.esc(l.codigo) + '</td><td>' +
        VD.esc(l.descricao) + '</td><td>' + (l.m2 ? VD.fmtMetragem(l.m2) : '0') + '</td><td>' +
        VD.esc(l.unidade) + '</td><td>' + (l.tamanho || 0) + '</td><td class="num">' +
        VD.fmtBRL(l.precoUnitario).replace('R$ ', '') + '</td><td class="num">' +
        VD.fmtBRL(l.total).replace('R$ ', '') + '</td></tr>';
    }).join('');
    function campo(rotulo, valor) {
      return '<div><strong>' + rotulo + '</strong> ' + VD.esc(valor || '') + '</div>';
    }
    return '<section class="orcamento-doc">' +
      '<header class="orc-topo"><div><h1>' + VD.esc(loja.nome.toUpperCase()) + '</h1>' +
      '<p>' + VD.esc(loja.endereco) + (loja.telefone ? ' - ' + VD.esc(loja.telefone) : '') + '</p>' +
      '<h2>Orçamento</h2></div><div class="orc-via">Impressão: ' + VD.fmtDataHora(new Date().toISOString()) +
      ' - Via ' + VD.esc(opcoes.via || 1) + '</div></header>' +
      '<div class="orc-grade"><div>' +
      campo('Cód.Cli.:', cliente.codigo) + campo('Cliente:', cliente.nome) +
      campo('Nº. Pedido:', pedido.numero) + campo('CPF/CNPJ:', cliente.cpfCnpj) +
      campo('RG/IE:', cliente.rgIe) + campo('Endereço:', cliente.endereco) +
      campo('Bairro:', cliente.bairro) + campo('Cidade:', cliente.cidade) +
      campo('CEP:', cliente.cep) + campo('Rota:', cliente.rota) +
      campo('Forma/Cond. Pagto:', fin.formaCondicao || fin.formaPagamento) +
      '</div><div>' +
      campo('Data de Prev.:', pedido.prazoEntrega ? VD.fmtData(pedido.prazoEntrega) : '') +
      campo('Data de Emis.:', VD.fmtDataHora(pedido.criadoEm || new Date().toISOString())) +
      campo('Nº. Prj:', proj.numeroProjeto || pedido.numeroProjeto) +
      campo('Nº. Ped. Cli.:', proj.referencia || pedido.referenciaCliente) +
      campo('UF:', cliente.uf) + campo('Celular:', cliente.celular) +
      campo('Telefone:', cliente.telefone) + campo('Usuário:', pedido.vendedor) +
      '</div></div>' +
      '<table class="orc-itens"><thead><tr><th>Qtde.</th><th>Cód.Produto</th><th>Descrição</th>' +
      '<th>M2</th><th>Unid.</th><th>Tam.</th><th>Unit. R$</th><th>Total R$</th></tr></thead>' +
      '<tbody>' + linhas + '</tbody></table>' +
      '<div class="orc-totais">' +
      '<div>Total Qtde. <strong>' + totalQtde + '</strong> &nbsp; M2 Total <strong>' + VD.fmtMetragem(m2Total) + '</strong></div>' +
      '<div>Valor <strong>' + VD.fmtBRL(pedido.subtotal != null ? pedido.subtotal : pedido.total) + '</strong></div>' +
      '<div>Acréscimo <strong>' + VD.fmtBRL(pedido.acrescimo || 0) + '</strong></div>' +
      '<div>Desconto <strong>' + VD.fmtBRL(pedido.descontoValor || 0) + '</strong> &nbsp; % Desc <strong>' + numero(pedido.descontoPct, 0) + '</strong></div>' +
      '<div class="orc-total">Total <strong>' + VD.fmtBRL(pedido.total) + '</strong></div>' +
      '<p class="orc-aviso">Confira o Pedido no Ato: NÃO ACEITAMOS RECLAMAÇÕES APÓS A ENTREGA</p>' +
      '<p class="orc-conferida">MERCADORIA CONFERIDA: ________________________________</p></div>' +
      '</section>';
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
