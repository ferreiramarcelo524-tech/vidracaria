/* ============================================================
   Vidraçaria — área do cliente
   Depende de (carregados antes, nesta ordem):
     config.js  -> window.VD_CONFIG {API_URL, LOJA_NOME, LOJA_WHATSAPP, LOJA_ENDERECO}
     comum.js   -> window.VD (catálogos, cálculos, formatação)
     api.js     -> VD.api(acao, dados) -> Promise
   ============================================================ */
(function () {
  'use strict';

  var VD = window.VD || {};
  var CFG = window.VD_CONFIG || {};

  /* ---------- utilidades locais (com reserva se comum.js faltar) ---------- */

  function $(id) { return document.getElementById(id); }

  function esc(valor) {
    if (typeof VD.esc === 'function') return VD.esc(valor);
    return String(valor == null ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtBRL(valor) {
    if (typeof VD.fmtBRL === 'function') return VD.fmtBRL(valor);
    var n = Number(valor) || 0;
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function fmtData(valor) {
    if (!valor) return '—';
    if (typeof VD.fmtData === 'function') return VD.fmtData(valor);
    var d = new Date(valor);
    return isNaN(d.getTime()) ? String(valor) : d.toLocaleDateString('pt-BR');
  }

  function fmtM2(valor) {
    var n = Number(valor);
    if (!isFinite(n)) return '—';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' m²';
  }

  function fmtNum(valor) {
    var n = Number(valor);
    return isFinite(n) ? n.toLocaleString('pt-BR') : '—';
  }

  function somenteDigitos(texto) { return String(texto || '').replace(/\D/g, ''); }

  function novoId() {
    return 'item-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function mostrar(el, visivel) { if (el) el.classList.toggle('oculto', !visivel); }

  function exibirAlerta(el, mensagem) {
    if (!el) return;
    if (mensagem) { el.textContent = mensagem; mostrar(el, true); }
    else { el.textContent = ''; mostrar(el, false); }
  }

  function mensagemErro(erro, padrao) {
    if (!erro) return padrao;
    if (typeof erro === 'string' && erro.trim()) return erro;
    if (erro.message && String(erro.message).trim()) return String(erro.message);
    return padrao;
  }

  /* ---------- catálogos do contrato (com reservas) ---------- */

  var PRODUTOS = VD.PRODUTOS || {
    vidro:   { nome: 'Vidro',   largMin: 100, largMax: 3000, altMin: 100, altMax: 3000 },
    porta:   { nome: 'Porta',   largMin: 500, largMax: 1200, altMin: 1800, altMax: 2600 },
    janela:  { nome: 'Janela',  largMin: 400, largMax: 3000, altMin: 400, altMax: 2200 },
    box:     { nome: 'Box',     largMin: 600, largMax: 2400, altMin: 1500, altMax: 2200 },
    espelho: { nome: 'Espelho', largMin: 200, largMax: 2400, altMin: 200, altMax: 2400 }
  };
  var TIPOS = VD.TIPOS || { comum: 'Comum', temperado: 'Temperado', laminado: 'Laminado' };
  var ESPESSURAS = VD.ESPESSURAS || [4, 6, 8, 10];
  var CORES = VD.CORES || { incolor: 'Incolor', verde: 'Verde', fume: 'Fumê', bronze: 'Bronze' };
  var ACABAMENTOS = VD.ACABAMENTOS || { nenhum: 'Nenhum', lapidado: 'Lapidado', bisote: 'Bisotê' };
  var STATUS = VD.STATUS || {
    novo: 'Novo', orcado: 'Orçado', aprovado: 'Aprovado', producao: 'Em produção',
    pronto: 'Pronto', instalacao: 'Em instalação', entregue: 'Entregue', cancelado: 'Cancelado'
  };
  var ETAPAS = ['novo', 'orcado', 'aprovado', 'producao', 'pronto', 'instalacao', 'entregue'];

  var CORES_SVG = {
    incolor: { preenchimento: '#dceef5', opacidade: 0.55, borda: '#7fb3c8' },
    verde:   { preenchimento: '#9fd3ae', opacidade: 0.75, borda: '#4e8a63' },
    fume:    { preenchimento: '#5a6570', opacidade: 0.85, borda: '#39424b' },
    bronze:  { preenchimento: '#b08d57', opacidade: 0.8,  borda: '#7d6238' }
  };

  /* ---------- estado ---------- */

  var estado = {
    produto: Object.keys(PRODUTOS)[0] || 'vidro',
    precos: VD.PRECOS_PADRAO || null,
    ferragens: VD.FERRAGENS_PADRAO || [],
    carrinho: [],          // itens calculados
    opcao: null,           // 'economica' | 'premium' | null (escolha manual)
    aplicandoOpcao: false, // evita limpar a opção ao aplicar o cartão
    pixPct: Number(CFG.DESCONTO_PIX_PCT != null ? CFG.DESCONTO_PIX_PCT : 5),
    parcelas: Number(CFG.PARCELAS_MAX || 12),
    editandoId: null,      // id do item em edição, ou null
    ultimoPedido: null     // {numero, total} após enviar
  };

  /* ---------- ferragens: normalização tolerante ao formato ---------- */

  function listaFerragens(bruto) {
    var lista = [];
    if (Array.isArray(bruto)) {
      lista = bruto.slice();
    } else if (bruto && typeof bruto === 'object') {
      Object.keys(bruto).forEach(function (chave) {
        var f = bruto[chave];
        if (f && typeof f === 'object') {
          var copia = {};
          Object.keys(f).forEach(function (k) { copia[k] = f[k]; });
          if (copia.id == null) copia.id = chave;
          lista.push(copia);
        }
      });
    }
    return lista.filter(function (f) { return f && typeof f === 'object'; }).map(function (f) {
      return {
        bruto: f,
        id: f.id != null ? String(f.id) : '',
        nome: f.nome || f.descricao || f.rotulo || String(f.id || 'Ferragem'),
        preco: Number(f.preco != null ? f.preco : (f.valor != null ? f.valor : 0)) || 0
      };
    });
  }

  function ferragemServeParaProduto(ferragem, produto) {
    var f = ferragem.bruto || {};
    var alvos = null;
    if (Array.isArray(f.produtos)) alvos = f.produtos;
    else if (Array.isArray(f.aplicavel)) alvos = f.aplicavel;
    else if (Array.isArray(f.aplicaveis)) alvos = f.aplicaveis;
    else if (typeof f.produto === 'string' && f.produto) alvos = [f.produto];
    else if (typeof f.categoria === 'string' && f.categoria) alvos = [f.categoria];
    if (!alvos || !alvos.length) return true; // sem restrição declarada: serve para todos
    return alvos.map(String).indexOf(String(produto)) !== -1;
  }

  function ferragensDoProduto(produto) {
    return listaFerragens(estado.ferragens).filter(function (f) {
      return f.id !== '' && ferragemServeParaProduto(f, produto);
    });
  }

  /* ---------- cálculos (via comum.js) ---------- */

  function calcularItem(item) {
    var calculado = null;
    if (typeof VD.calcularItem === 'function') {
      try { calculado = VD.calcularItem(item, estado.precos, estado.ferragens); } catch (e) { calculado = null; }
    }
    var base = (calculado && typeof calculado === 'object') ? calculado : item;
    var resultado = {};
    Object.keys(item).forEach(function (k) { resultado[k] = item[k]; });
    Object.keys(base).forEach(function (k) { resultado[k] = base[k]; });
    if (resultado.total == null) {
      var area = (Number(resultado.largura) || 0) * (Number(resultado.altura) || 0) / 1000000;
      if (resultado.areaReal == null) resultado.areaReal = area;
      if (resultado.areaCobrada == null) resultado.areaCobrada = area;
      resultado.total = 0;
    }
    return resultado;
  }

  function calcularPedido(itens) {
    var resultado = null;
    if (typeof VD.calcularPedido === 'function') {
      try { resultado = VD.calcularPedido(itens, 0, estado.precos, estado.ferragens); } catch (e) { resultado = null; }
    }
    var subtotal = itens.reduce(function (soma, i) { return soma + (Number(i.total) || 0); }, 0);
    if (typeof resultado === 'number' && isFinite(resultado)) {
      return { subtotal: subtotal, desconto: 0, total: resultado };
    }
    if (resultado && typeof resultado === 'object') {
      return {
        subtotal: resultado.subtotal != null ? Number(resultado.subtotal) : subtotal,
        desconto: Number(resultado.desconto || resultado.valorDesconto || 0) || 0,
        total: resultado.total != null ? Number(resultado.total) : subtotal
      };
    }
    return { subtotal: subtotal, desconto: 0, total: subtotal };
  }

  function descricaoItem(item) {
    if (typeof VD.descricaoItem === 'function') {
      try {
        var texto = VD.descricaoItem(item);
        if (texto) return String(texto);
      } catch (e) { /* cai para a descrição local */ }
    }
    var produto = (PRODUTOS[item.produto] && PRODUTOS[item.produto].nome) || item.produto || 'Item';
    var partes = [produto];
    if (TIPOS[item.tipo]) partes.push(TIPOS[item.tipo]);
    if (item.espessura) partes.push(item.espessura + ' mm');
    if (CORES[item.cor]) partes.push(CORES[item.cor]);
    if (item.acabamento && item.acabamento !== 'nenhum' && ACABAMENTOS[item.acabamento]) {
      partes.push(ACABAMENTOS[item.acabamento]);
    }
    return partes.join(' · ');
  }

  function medidasTexto(item) {
    return fmtNum(item.largura) + ' × ' + fmtNum(item.altura) + ' mm' +
      (Number(item.quantidade) > 1 ? ' · ' + fmtNum(item.quantidade) + ' un.' : '');
  }

  /* ---------- leitura / validação do formulário de item ---------- */

  function limitesProduto(produto) {
    var p = PRODUTOS[produto] || {};
    return {
      largMin: Number(p.largMin) || 1, largMax: Number(p.largMax) || 10000,
      altMin: Number(p.altMin) || 1, altMax: Number(p.altMax) || 10000,
      nome: p.nome || produto
    };
  }

  function lerItemFormulario() {
    var espessuraBruta = $('campo-espessura').value;
    var espessuraNum = Number(espessuraBruta);
    return {
      id: estado.editandoId || novoId(),
      produto: estado.produto,
      tipo: $('campo-tipo').value,
      espessura: isFinite(espessuraNum) && espessuraBruta !== '' ? espessuraNum : espessuraBruta,
      cor: $('campo-cor').value,
      acabamento: $('campo-acabamento').value,
      furos: Math.max(0, parseInt($('campo-furos').value, 10) || 0),
      ferragemId: $('campo-ferragem').value || null,
      instalacao: !!$('campo-instalacao').checked,
      largura: Number($('campo-largura').value),
      altura: Number($('campo-altura').value),
      vao: { largura: Number($('campo-largura').value), altura: Number($('campo-altura').value) },
      projeto: {
        referencia: $('campo-referencia') ? $('campo-referencia').value.trim() : '',
        projetista: '', modelo: '', numeroCliente: '',
        impressoDesteLado: false, impressoOposto: false
      },
      quantidade: Math.max(1, parseInt($('campo-quantidade').value, 10) || 1),
      opcao: estado.opcao,
      obs: $('campo-obs').value.trim()
    };
  }

  function validarItem(item) {
    var lim = limitesProduto(item.produto);
    var erros = [];
    if (!isFinite(item.largura) || item.largura <= 0) {
      erros.push('Informe a largura em mm.');
    } else if (item.largura < lim.largMin || item.largura > lim.largMax) {
      erros.push('Largura fora do limite para ' + lim.nome + ': entre ' +
        fmtNum(lim.largMin) + ' e ' + fmtNum(lim.largMax) + ' mm.');
    }
    if (!isFinite(item.altura) || item.altura <= 0) {
      erros.push('Informe a altura em mm.');
    } else if (item.altura < lim.altMin || item.altura > lim.altMax) {
      erros.push('Altura fora do limite para ' + lim.nome + ': entre ' +
        fmtNum(lim.altMin) + ' e ' + fmtNum(lim.altMax) + ' mm.');
    }
    if (!isFinite(Number(item.quantidade)) || Number(item.quantidade) < 1) {
      erros.push('Quantidade deve ser ao menos 1.');
    }
    return erros;
  }

  function marcarCamposInvalidos(item) {
    var lim = limitesProduto(item.produto);
    $('campo-largura').classList.toggle('invalido',
      !isFinite(item.largura) || item.largura < lim.largMin || item.largura > lim.largMax);
    $('campo-altura').classList.toggle('invalido',
      !isFinite(item.altura) || item.altura < lim.altMin || item.altura > lim.altMax);
  }

  /* ---------- preview SVG ---------- */

  function desenhoProduto(produto, x, y, w, h, cor) {
    var s = '';
    var traco = 'stroke="' + cor.borda + '" stroke-width="2.5"';
    var vidro = 'fill="' + cor.preenchimento + '" fill-opacity="' + cor.opacidade + '" ' + traco;
    var metal = 'fill="#8fa5b0" stroke="#5f737d" stroke-width="1.2"';

    function ret(rx, ry, rw, rh, estilo) {
      return '<rect x="' + rx.toFixed(1) + '" y="' + ry.toFixed(1) +
        '" width="' + Math.max(1, rw).toFixed(1) + '" height="' + Math.max(1, rh).toFixed(1) +
        '" ' + estilo + '/>';
    }

    if (produto === 'box') {
      var fixo = w * 0.38;
      s += ret(x, y, fixo, h, vidro);                       // painel fixo
      s += ret(x + fixo, y, w - fixo, h, vidro);            // porta
      s += '<line x1="' + (x + fixo).toFixed(1) + '" y1="' + y + '" x2="' + (x + fixo).toFixed(1) +
        '" y2="' + (y + h) + '" stroke="' + cor.borda + '" stroke-width="4"/>';
      var px = x + fixo + 14, py = y + h * 0.42, ph = Math.min(64, h * 0.3);
      s += ret(px, py, 6, ph, metal);                       // puxador vertical
      s += ret(px - 3, py, 12, 5, metal) + ret(px - 3, py + ph - 5, 12, 5, metal);
    } else if (produto === 'porta') {
      s += ret(x, y, w, h, vidro);
      var hx = x + w - 26, hy = y + h * 0.44;
      s += ret(hx, hy, 34, 7, metal);                       // puxador horizontal
      s += ret(hx + 4, hy - 6, 6, 19, metal);
      [0.14, 0.5, 0.86].forEach(function (f) {              // dobradiças
        s += ret(x - 4, y + h * f - 11, 9, 22, metal);
      });
    } else if (produto === 'janela') {
      s += ret(x, y, w, h, 'fill="#e8f2f6" stroke="#5f737d" stroke-width="7"'); // caixilho
      var folha = w / 2;
      s += ret(x + 7, y + 7, folha - 10, h - 14, vidro);
      s += ret(x + folha + 3, y + 7, folha - 10, h - 14, vidro);
      s += '<line x1="' + (x + folha).toFixed(1) + '" y1="' + y + '" x2="' + (x + folha).toFixed(1) +
        '" y2="' + (y + h) + '" stroke="#5f737d" stroke-width="6"/>';
      s += ret(x + folha - 16, y + h / 2 - 4, 12, 8, metal); // fechos
      s += ret(x + folha + 4, y + h / 2 - 4, 12, 8, metal);
    } else if (produto === 'espelho') {
      s += ret(x, y, w, h, 'fill="#c9a86a" stroke="#96793f" stroke-width="3"'); // moldura
      var m = Math.min(12, w * 0.05, h * 0.05);
      s += ret(x + m, y + m, w - 2 * m, h - 2 * m,
        'fill="' + cor.preenchimento + '" fill-opacity="' + Math.max(cor.opacidade, 0.75) +
        '" stroke="' + cor.borda + '" stroke-width="1.5"');
      s += '<polygon points="' +
        (x + w * 0.18) + ',' + (y + h - m) + ' ' + (x + w * 0.55) + ',' + (y + m) + ' ' +
        (x + w * 0.72) + ',' + (y + m) + ' ' + (x + w * 0.35) + ',' + (y + h - m) +
        '" fill="#ffffff" fill-opacity="0.45"/>';           // brilho diagonal
      s += '<polygon points="' +
        (x + w * 0.48) + ',' + (y + h - m) + ' ' + (x + w * 0.82) + ',' + (y + m) + ' ' +
        (x + w * 0.9) + ',' + (y + m) + ' ' + (x + w * 0.56) + ',' + (y + h - m) +
        '" fill="#ffffff" fill-opacity="0.3"/>';
    } else { // vidro simples
      s += ret(x, y, w, h, vidro);
      s += '<line x1="' + (x + w * 0.12).toFixed(1) + '" y1="' + (y + h * 0.88).toFixed(1) +
        '" x2="' + (x + w * 0.55).toFixed(1) + '" y2="' + (y + h * 0.12).toFixed(1) +
        '" stroke="#ffffff" stroke-opacity="0.55" stroke-width="7"/>';
    }
    return s;
  }

  function svgPreview(item) {
    if (typeof VD.svgTecnico === 'function') {
      return VD.svgTecnico(item, { larguraPx: 520, alturaPx: 400 });
    }
    return '';
  }

  function atualizarPreview() {
    var item = lerItemFormulario();
    $('preview-svg').innerHTML = svgPreview(item);
    marcarCamposInvalidos(item);

    var erros = validarItem(item);
    if (erros.length) {
      $('preview-area-real').textContent = '—';
      $('preview-area-cobrada').textContent = '—';
      $('preview-peso').textContent = '—';
      $('preview-preco').textContent = '—';
      $('opcoes-preco').innerHTML = '';
      $('preview-detalhe').textContent = erros[0];
      return;
    }
    var calc = calcularItem(item);
    $('preview-area-real').textContent = fmtM2(calc.areaReal);
    $('preview-area-cobrada').textContent = fmtM2(calc.areaCobrada) +
      (Number(calc.areaCobrada) > Number(calc.areaReal) ? ' (mín.)' : '');
    $('preview-peso').textContent = calc.pesoKg != null
      ? fmtNum(calc.pesoKg) + ' kg' : '—';
    $('preview-preco').textContent = fmtBRL(calc.total);
    renderizarOpcoes(item);

    var partes = [];
    if (calc.precoM2 != null) partes.push(fmtBRL(calc.precoM2) + '/m²');
    if (Number(calc.valorAcabamento) > 0) partes.push('acabamento ' + fmtBRL(calc.valorAcabamento));
    if (Number(calc.valorFerragens) > 0) partes.push('ferragens ' + fmtBRL(calc.valorFerragens));
    if (Number(calc.valorInstalacao) > 0) partes.push('instalação ' + fmtBRL(calc.valorInstalacao));
    if (Number(item.quantidade) > 1) partes.push(fmtNum(item.quantidade) + ' unidades');
    $('preview-detalhe').textContent = partes.join(' · ');
  }

  /* ---------- opções Econômica/Premium e pagamento ---------- */

  function simular(total) {
    if (typeof VD.simularPagamento === 'function') {
      return VD.simularPagamento(total, estado.pixPct, CFG.PARCELAS_MAX || 12);
    }
    return { pix: { descontoPct: estado.pixPct, valor: total }, parcelas: [] };
  }

  function renderizarOpcoes(item) {
    var caixa = $('opcoes-preco');
    if (!caixa || typeof VD.opcoesItem !== 'function') return;
    var opcoes;
    try { opcoes = VD.opcoesItem(item, estado.precos, estado.ferragens); }
    catch (e) { caixa.innerHTML = ''; return; }
    caixa.innerHTML = '';
    opcoes.forEach(function (op) {
      var pag = simular(op.calculado.total);
      var ultima = pag.parcelas[pag.parcelas.length - 1];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opcao-preco' + (estado.opcao === op.id ? ' selecionada' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', estado.opcao === op.id ? 'true' : 'false');
      btn.innerHTML =
        '<span class="opcao-nome">' + esc(op.nome) + '</span>' +
        '<span class="opcao-desc">' + esc(op.descricao) + '</span>' +
        '<span class="opcao-valor">' + esc(fmtBRL(op.calculado.total)) + '</span>' +
        '<span class="opcao-pag">Pix ' + esc(fmtBRL(pag.pix.valor)) +
          (ultima ? ' · ou ' + ultima.n + 'x de ' + esc(fmtBRL(ultima.valorParcela)) : '') +
        '</span>';
      btn.addEventListener('click', function () { aplicarOpcao(op); });
      caixa.appendChild(btn);
    });
  }

  function aplicarOpcao(op) {
    estado.aplicandoOpcao = true;
    estado.opcao = op.id;
    $('campo-cor').value = op.item.cor;
    $('campo-acabamento').value = op.item.acabamento;
    estado.aplicandoOpcao = false;
    atualizarPreview();
  }

  function rotuloOpcao(item) {
    if (item.opcao === 'economica') return 'Opção Econômica';
    if (item.opcao === 'premium') return 'Opção Premium';
    return '';
  }

  /* ---------- montagem dos controles ---------- */

  function iconeProduto(produto) {
    var traco = 'fill="#dceef5" stroke="#0f6f8f" stroke-width="2.5"';
    var desenhos = {
      vidro: '<rect x="8" y="8" width="32" height="32" ' + traco + '/>' +
        '<line x1="14" y1="36" x2="32" y2="12" stroke="#fff" stroke-width="4"/>',
      porta: '<rect x="14" y="4" width="20" height="40" ' + traco + '/>' +
        '<rect x="27" y="22" width="9" height="3.5" fill="#5f737d"/>',
      janela: '<rect x="5" y="9" width="38" height="30" fill="#e8f2f6" stroke="#5f737d" stroke-width="3.5"/>' +
        '<rect x="9" y="13" width="13" height="22" ' + traco + '/>' +
        '<rect x="26" y="13" width="13" height="22" ' + traco + '/>',
      box: '<rect x="6" y="7" width="15" height="34" ' + traco + '/>' +
        '<rect x="21" y="7" width="21" height="34" ' + traco + '/>' +
        '<rect x="25" y="19" width="3.5" height="12" fill="#5f737d"/>',
      espelho: '<rect x="9" y="5" width="30" height="38" fill="#c9a86a" stroke="#96793f" stroke-width="2.5"/>' +
        '<rect x="13" y="9" width="22" height="30" fill="#dceef5"/>' +
        '<line x1="17" y1="36" x2="30" y2="12" stroke="#fff" stroke-width="4"/>'
    };
    return '<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">' +
      (desenhos[produto] || desenhos.vidro) + '</svg>';
  }

  function montarProdutos() {
    var caixa = $('produtos-cards');
    caixa.innerHTML = '';
    Object.keys(PRODUTOS).forEach(function (chave) {
      var p = PRODUTOS[chave] || {};
      var lim = limitesProduto(chave);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'produto-card' + (chave === estado.produto ? ' selecionado' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', chave === estado.produto ? 'true' : 'false');
      btn.dataset.produto = chave;
      btn.innerHTML = iconeProduto(chave) +
        '<span class="produto-nome">' + esc(p.nome || chave) + '</span>' +
        '<span class="produto-limites">' + esc(fmtNum(lim.largMin)) + '–' + esc(fmtNum(lim.largMax)) +
        ' × ' + esc(fmtNum(lim.altMin)) + '–' + esc(fmtNum(lim.altMax)) + ' mm</span>';
      btn.addEventListener('click', function () { selecionarProduto(chave, true); });
      caixa.appendChild(btn);
    });
  }

  function preencherSelect(select, opcoes, valorAtual) {
    select.innerHTML = '';
    opcoes.forEach(function (op) {
      var el = document.createElement('option');
      el.value = op.valor;
      el.textContent = op.rotulo;
      select.appendChild(el);
    });
    if (valorAtual != null && opcoes.some(function (op) { return String(op.valor) === String(valorAtual); })) {
      select.value = String(valorAtual);
    }
  }

  function montarSelectsBasicos() {
    preencherSelect($('campo-tipo'),
      Object.keys(TIPOS).map(function (k) { return { valor: k, rotulo: TIPOS[k] }; }),
      $('campo-tipo').value || 'temperado');
    preencherSelect($('campo-espessura'),
      ESPESSURAS.map(function (e) { return { valor: e, rotulo: e + ' mm' }; }),
      $('campo-espessura').value || 8);
    preencherSelect($('campo-cor'),
      Object.keys(CORES).map(function (k) { return { valor: k, rotulo: CORES[k] }; }),
      $('campo-cor').value || 'incolor');
    preencherSelect($('campo-acabamento'),
      Object.keys(ACABAMENTOS).map(function (k) { return { valor: k, rotulo: ACABAMENTOS[k] }; }),
      $('campo-acabamento').value || 'nenhum');
  }

  function montarFerragens(valorAtual) {
    var opcoes = [{ valor: '', rotulo: 'Sem ferragens' }].concat(
      ferragensDoProduto(estado.produto).map(function (f) {
        return {
          valor: f.id,
          rotulo: f.nome + (f.preco > 0 ? ' — ' + fmtBRL(f.preco) : '')
        };
      })
    );
    preencherSelect($('campo-ferragem'), opcoes, valorAtual != null ? valorAtual : $('campo-ferragem').value);
  }

  function atualizarLimites() {
    var lim = limitesProduto(estado.produto);
    var largura = $('campo-largura'), altura = $('campo-altura');
    largura.min = lim.largMin; largura.max = lim.largMax;
    altura.min = lim.altMin; altura.max = lim.altMax;
    var sl = $('slider-largura'), sa = $('slider-altura');
    if (sl) { sl.min = lim.largMin; sl.max = lim.largMax; }
    if (sa) { sa.min = lim.altMin; sa.max = lim.altMax; }
    $('limites-largura').textContent = 'De ' + fmtNum(lim.largMin) + ' a ' + fmtNum(lim.largMax) + ' mm';
    $('limites-altura').textContent = 'De ' + fmtNum(lim.altMin) + ' a ' + fmtNum(lim.altMax) + ' mm';
  }

  function selecionarProduto(produto, ajustarMedidas) {
    estado.produto = produto;
    montarProdutos();
    atualizarLimites();
    montarFerragens();
    if (ajustarMedidas) {
      var lim = limitesProduto(produto);
      var largura = $('campo-largura'), altura = $('campo-altura');
      var l = Number(largura.value), a = Number(altura.value);
      if (!isFinite(l) || l < lim.largMin || l > lim.largMax) {
        largura.value = Math.min(Math.max(1000, lim.largMin), lim.largMax);
      }
      if (!isFinite(a) || a < lim.altMin || a > lim.altMax) {
        altura.value = Math.min(Math.max(1000, lim.altMin), lim.altMax);
      }
    }
    sincronizarSliders();
    atualizarPreview();
  }

  function sincronizarSliders() {
    var sl = $('slider-largura'), sa = $('slider-altura');
    if (sl) sl.value = $('campo-largura').value;
    if (sa) sa.value = $('campo-altura').value;
  }

  /* ---------- carrinho ---------- */

  function recalcularCarrinho() {
    estado.carrinho = estado.carrinho.map(function (item) { return calcularItem(item); });
  }

  function renderizarCarrinho() {
    var lista = $('carrinho-lista');
    lista.innerHTML = '';
    mostrar($('carrinho-vazio'), estado.carrinho.length === 0);
    mostrar($('carrinho-resumo'), estado.carrinho.length > 0);

    estado.carrinho.forEach(function (item) {
      var div = document.createElement('div');
      div.className = 'carrinho-item' + (item.id === estado.editandoId ? ' editando' : '');

      var extras = [];
      if (rotuloOpcao(item)) extras.push(rotuloOpcao(item));
      if (item.pesoKg != null) extras.push('peso aprox. ' + fmtNum(item.pesoKg) + ' kg');
      if (Number(item.furos) > 0) extras.push(fmtNum(item.furos) + ' furo(s)');
      if (item.instalacao) extras.push('com instalação');
      if (item.obs) extras.push('Obs.: ' + item.obs);

      div.innerHTML =
        '<div class="carrinho-item-info">' +
          '<p class="carrinho-item-titulo">' + esc(descricaoItem(item)) + '</p>' +
          '<p class="carrinho-item-detalhe">' + esc(medidasTexto(item)) +
            ' · área cobrada ' + esc(fmtM2(item.areaCobrada)) +
            (extras.length ? ' · ' + esc(extras.join(' · ')) : '') + '</p>' +
          '<div class="carrinho-item-acoes">' +
            '<button type="button" class="btn btn-secundario btn-pequeno" data-acao="editar">Editar</button>' +
            '<button type="button" class="btn btn-secundario btn-pequeno" data-acao="duplicar">Duplicar</button>' +
            '<button type="button" class="btn btn-perigo btn-pequeno" data-acao="remover">Remover</button>' +
          '</div>' +
        '</div>' +
        '<div class="carrinho-item-valor"><span class="valor">' + esc(fmtBRL(item.total)) + '</span></div>';

      div.querySelector('[data-acao="editar"]').addEventListener('click', function () { editarItem(item.id); });
      div.querySelector('[data-acao="duplicar"]').addEventListener('click', function () { duplicarItem(item.id); });
      div.querySelector('[data-acao="remover"]').addEventListener('click', function () { removerItem(item.id); });
      lista.appendChild(div);
    });

    var pedido = calcularPedido(estado.carrinho);
    $('carrinho-subtotal').textContent = fmtBRL(pedido.subtotal);
    $('carrinho-total').textContent = fmtBRL(pedido.total);
    var pag = simular(pedido.total);
    $('carrinho-pix').textContent = fmtBRL(pag.pix.valor) +
      (pag.pix.economia > 0 ? ' (economia de ' + fmtBRL(pag.pix.economia) + ')' : '');
    var sel = $('parcelas-select');
    if (sel && !sel.options.length) {
      pag.parcelas.forEach(function (par) {
        var el = document.createElement('option');
        el.value = par.n;
        el.textContent = par.n + 'x';
        sel.appendChild(el);
      });
      sel.value = String(Math.min(estado.parcelas, pag.parcelas.length || 1));
    }
    var escolhida = pag.parcelas.filter(function (par) {
      return par.n === Number(estado.parcelas);
    })[0] || pag.parcelas[pag.parcelas.length - 1];
    $('carrinho-parcela').textContent = escolhida
      ? escolhida.n + 'x de ' + fmtBRL(escolhida.valorParcela) : '—';
  }

  function limparFormularioItem() {
    estado.editandoId = null;
    $('titulo-form-item').textContent = 'Novo item';
    $('btn-adicionar').textContent = 'Adicionar ao carrinho';
    mostrar($('btn-cancelar-edicao'), false);
    $('campo-furos').value = 0;
    $('campo-quantidade').value = 1;
    $('campo-instalacao').checked = false;
    $('campo-obs').value = '';
    exibirAlerta($('erro-item'), '');
    selecionarProduto(estado.produto, true);
    renderizarCarrinho();
  }

  function editarItem(id) {
    var item = estado.carrinho.filter(function (i) { return i.id === id; })[0];
    if (!item) return;
    estado.editandoId = id;
    estado.produto = item.produto;
    montarProdutos();
    atualizarLimites();
    montarSelectsBasicos();
    $('campo-tipo').value = item.tipo;
    $('campo-espessura').value = String(item.espessura);
    $('campo-cor').value = item.cor;
    $('campo-acabamento').value = item.acabamento;
    $('campo-largura').value = item.largura;
    $('campo-altura').value = item.altura;
    $('campo-furos').value = item.furos || 0;
    $('campo-quantidade').value = item.quantidade || 1;
    montarFerragens(item.ferragemId || '');
    $('campo-instalacao').checked = !!item.instalacao;
    $('campo-obs').value = item.obs || '';
    estado.opcao = item.opcao || null;
    sincronizarSliders();
    $('titulo-form-item').textContent = 'Editando item';
    $('btn-adicionar').textContent = 'Salvar alterações';
    mostrar($('btn-cancelar-edicao'), true);
    exibirAlerta($('erro-item'), '');
    atualizarPreview();
    renderizarCarrinho();
    $('form-item').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function duplicarItem(id) {
    var item = estado.carrinho.filter(function (i) { return i.id === id; })[0];
    if (!item) return;
    var copia = {};
    Object.keys(item).forEach(function (k) { copia[k] = item[k]; });
    copia.id = novoId();
    estado.carrinho.push(calcularItem(copia));
    renderizarCarrinho();
  }

  function removerItem(id) {
    estado.carrinho = estado.carrinho.filter(function (i) { return i.id !== id; });
    if (estado.editandoId === id) { limparFormularioItem(); return; }
    renderizarCarrinho();
  }

  function aoEnviarItem(evento) {
    evento.preventDefault();
    var item = lerItemFormulario();
    var erros = validarItem(item);
    if (erros.length) {
      exibirAlerta($('erro-item'), erros.join(' '));
      marcarCamposInvalidos(item);
      return;
    }
    exibirAlerta($('erro-item'), '');
    var calculado = calcularItem(item);
    if (estado.editandoId) {
      estado.carrinho = estado.carrinho.map(function (i) {
        return i.id === estado.editandoId ? calculado : i;
      });
    } else {
      estado.carrinho.push(calculado);
    }
    limparFormularioItem();
    $('card-carrinho').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- cliente / pedido ---------- */

  function lerCliente() {
    return {
      nome: $('cliente-nome').value.trim(),
      telefone: $('cliente-telefone').value.trim(),
      email: $('cliente-email').value.trim(),
      endereco: $('cliente-endereco').value.trim()
    };
  }

  function validarEnvio() {
    var erros = [];
    var cliente = lerCliente();
    if (!estado.carrinho.length) erros.push('Adicione ao menos um item ao carrinho.');
    if (!cliente.nome) erros.push('Informe seu nome.');
    if (somenteDigitos(cliente.telefone).length < 10) {
      erros.push('Informe um telefone/WhatsApp válido, com DDD (ao menos 10 dígitos).');
    }
    if (cliente.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cliente.email)) {
      erros.push('O e-mail informado não parece válido.');
    }
    return erros;
  }

  function itensParaEnvio() {
    return estado.carrinho.map(function (item) {
      return {
        id: item.id, produto: item.produto, tipo: item.tipo, espessura: item.espessura,
        cor: item.cor, acabamento: item.acabamento, furos: item.furos,
        ferragemId: item.ferragemId || null, instalacao: !!item.instalacao,
        largura: item.largura, altura: item.altura, vao: item.vao || null,
        pecas: item.pecas || null, projeto: item.projeto || null,
        ferragensCodificadas: item.ferragensCodificadas || [],
        itensAvulsos: item.itensAvulsos || [],
        quantidade: item.quantidade, opcao: item.opcao || null,
        pesoKg: item.pesoKg != null ? item.pesoKg : null, obs: item.obs || ''
      };
    });
  }

  function enviarPedido() {
    exibirAlerta($('erro-pedido'), '');
    exibirAlerta($('sucesso-pedido'), '');
    var erros = validarEnvio();
    if (erros.length) { exibirAlerta($('erro-pedido'), erros.join(' ')); return; }
    if (typeof VD.api !== 'function') {
      exibirAlerta($('erro-pedido'),
        'O envio online não está disponível no momento. Use o botão do WhatsApp para mandar seu orçamento.');
      return;
    }
    var btn = $('btn-enviar');
    btn.disabled = true;
    btn.textContent = 'Enviando…';

    VD.api('criarPedido', { cliente: lerCliente(), itens: itensParaEnvio() })
      .then(function (resposta) {
        resposta = resposta || {};
        var pedido = resposta.pedido || {};
        var numero = resposta.numero != null ? resposta.numero : pedido.numero;
        var total = resposta.total != null ? resposta.total : pedido.total;
        estado.ultimoPedido = { numero: numero, total: total };
        var msg = 'Pedido enviado com sucesso!';
        if (numero != null) msg += ' Número do pedido: ' + numero + '.';
        if (total != null) msg += ' Total: ' + fmtBRL(total) + '.';
        msg += ' Guarde o número e use a aba “Acompanhar pedido” com seu telefone.';
        exibirAlerta($('sucesso-pedido'), msg);
        $('sucesso-pedido').scrollIntoView({ behavior: 'smooth', block: 'center' });
      })
      .catch(function (erro) {
        exibirAlerta($('erro-pedido'), mensagemErro(erro,
          'Não foi possível enviar o pedido agora. Confira sua conexão e tente de novo, ou envie pelo WhatsApp.'));
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Enviar pedido';
      });
  }

  /* ---------- resumo / WhatsApp / impressão ---------- */

  function linhasResumo() {
    return estado.carrinho.map(function (item, indice) {
      var linha = (indice + 1) + '. ' + descricaoItem(item) + ' — ' + medidasTexto(item) +
        (rotuloOpcao(item) ? ' — ' + rotuloOpcao(item) : '') +
        (item.pesoKg != null ? ' — peso aprox. ' + fmtNum(item.pesoKg) + ' kg' : '') +
        ' — ' + fmtBRL(item.total);
      if (item.obs) linha += ' (Obs.: ' + item.obs + ')';
      return linha;
    });
  }

  function textoResumo(incluirPedido) {
    var cliente = lerCliente();
    var pedido = calcularPedido(estado.carrinho);
    var linhas = [];
    linhas.push('Olá, ' + (CFG.LOJA_NOME || 'Vidraçaria') + '!');
    if (incluirPedido && estado.ultimoPedido && estado.ultimoPedido.numero != null) {
      linhas.push('Acabei de enviar o pedido nº ' + estado.ultimoPedido.numero + ' pelo site.');
    } else {
      linhas.push('Gostaria de um orçamento:');
    }
    linhas.push('');
    linhas = linhas.concat(linhasResumo());
    linhas.push('');
    var totalMsg = incluirPedido && estado.ultimoPedido && estado.ultimoPedido.total != null
      ? estado.ultimoPedido.total : pedido.total;
    linhas.push('Total: ' + fmtBRL(totalMsg));
    var pag = simular(totalMsg);
    linhas.push('No Pix (' + fmtNum(pag.pix.descontoPct) + '% de desconto): ' + fmtBRL(pag.pix.valor));
    var par = pag.parcelas.filter(function (x) { return x.n === Number(estado.parcelas); })[0];
    if (par) linhas.push('No cartão: ' + par.n + 'x de ' + fmtBRL(par.valorParcela) + ' (sem juros na simulação)');
    if (cliente.nome) linhas.push('Nome: ' + cliente.nome);
    if (cliente.telefone) linhas.push('Telefone: ' + cliente.telefone);
    if (cliente.endereco) linhas.push('Endereço: ' + cliente.endereco);
    return linhas.join('\n');
  }

  function abrirWhatsApp() {
    exibirAlerta($('erro-pedido'), '');
    if (!estado.carrinho.length) {
      exibirAlerta($('erro-pedido'), 'Adicione ao menos um item ao carrinho antes de enviar pelo WhatsApp.');
      return;
    }
    var numeroLoja = somenteDigitos(CFG.LOJA_WHATSAPP);
    if (!numeroLoja) {
      exibirAlerta($('erro-pedido'), 'O WhatsApp da loja não está configurado. Tente o botão “Enviar pedido”.');
      return;
    }
    var url = 'https://wa.me/' + numeroLoja + '?text=' +
      encodeURIComponent(textoResumo(!!estado.ultimoPedido));
    window.open(url, '_blank', 'noopener');
  }

  function copiarOrcamento() {
    exibirAlerta($('erro-pedido'), '');
    if (!estado.carrinho.length) {
      exibirAlerta($('erro-pedido'), 'Adicione ao menos um item ao carrinho antes de copiar o orçamento.');
      return;
    }
    var texto = textoResumo(!!estado.ultimoPedido);
    function pronto() {
      exibirAlerta($('sucesso-pedido'), 'Orçamento copiado — cole onde quiser (WhatsApp, e-mail…).');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(pronto).catch(function () { copiarFallback(texto, pronto); });
    } else {
      copiarFallback(texto, pronto);
    }
  }

  function copiarFallback(texto, pronto) {
    var ta = document.createElement('textarea');
    ta.value = texto;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); pronto(); }
    catch (e) {
      exibirAlerta($('erro-pedido'), 'Não foi possível copiar automaticamente. Use o botão do WhatsApp.');
    }
    document.body.removeChild(ta);
  }

  function imprimirOrcamento() {
    exibirAlerta($('erro-pedido'), '');
    if (!estado.carrinho.length) {
      exibirAlerta($('erro-pedido'), 'Adicione ao menos um item ao carrinho antes de gerar o PDF.');
      return;
    }
    var cliente = lerCliente();
    var calculo = calcularPedido(estado.carrinho);
    var pedidoDoc = {
      numero: estado.ultimoPedido && estado.ultimoPedido.numero,
      cliente: cliente, itens: estado.carrinho,
      subtotal: calculo.subtotal, descontoValor: calculo.descontoValor,
      total: calculo.total, criadoEm: new Date().toISOString(),
      projeto: (estado.carrinho[0] && estado.carrinho[0].projeto) || {},
      financeiro: {}
    };
    $('impressao').innerHTML = VD.htmlOrcamento(pedidoDoc) +
      estado.carrinho.map(function (item) { return VD.htmlFolhaProjeto(pedidoDoc, item); }).join('');
    window.print();
  }

  /* ---------- acompanhamento ---------- */

  function rotuloStatus(status) {
    return STATUS[status] || status || '—';
  }

  function classeStatus(status) {
    return 'st-' + String(status || 'novo').toLowerCase();
  }

  function linhaDoTempo(status) {
    if (status === 'cancelado') {
      return '<ol class="linha-tempo"><li class="etapa cancelada atual">' +
        '<span class="ponto"></span>Cancelado</li></ol>' +
        '<div class="alerta alerta-erro">Este pedido foi cancelado. ' +
        'Se tiver dúvidas, fale com a loja pelo WhatsApp.</div>';
    }
    var indiceAtual = ETAPAS.indexOf(status);
    if (indiceAtual === -1) indiceAtual = 0;
    var itens = ETAPAS.map(function (etapa, i) {
      var classe = i < indiceAtual ? 'concluida' : (i === indiceAtual ? 'atual concluida' : '');
      return '<li class="etapa ' + classe + '"><span class="ponto"></span>' +
        esc(rotuloStatus(etapa)) + '</li>';
    }).join('');
    return '<ol class="linha-tempo">' + itens + '</ol>';
  }

  function renderizarAcompanhamento(pedido) {
    var itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    var linhas = itens.map(function (itemBruto, indice) {
      var item = calcularItem(itemBruto);
      // O acompanhamento não traz custos: prefere o total que vier no item.
      var totalItem = itemBruto.total != null ? itemBruto.total : item.total;
      return '<tr><td>' + (indice + 1) + '</td>' +
        '<td>' + esc(descricaoItem(item)) + '</td>' +
        '<td>' + esc(medidasTexto(item)) + '</td>' +
        '<td class="numero valor">' + esc(fmtBRL(totalItem)) + '</td></tr>';
    }).join('');

    var cliente = pedido.cliente || {};
    $('resultado-acompanhar').innerHTML =
      '<h3>Pedido nº ' + esc(pedido.numero != null ? pedido.numero : '—') + ' ' +
        '<span class="badge badge-status ' + esc(classeStatus(pedido.status)) + '">' +
        esc(rotuloStatus(pedido.status)) + '</span></h3>' +
      linhaDoTempo(pedido.status) +
      '<div class="form-grid">' +
        '<p><strong>Realizado em:</strong> ' + esc(fmtData(pedido.criadoEm)) + '</p>' +
        '<p><strong>Prazo de entrega:</strong> ' +
          esc(pedido.prazoEntrega ? fmtData(pedido.prazoEntrega) : 'a confirmar pela loja') + '</p>' +
        (cliente.nome ? '<p><strong>Cliente:</strong> ' + esc(cliente.nome) + '</p>' : '') +
        '<p><strong>Total:</strong> <span class="valor">' + esc(fmtBRL(pedido.total)) + '</span></p>' +
      '</div>' +
      (linhas
        ? '<div class="tabela-wrap"><table class="tabela">' +
            '<thead><tr><th>#</th><th>Item</th><th>Medidas</th>' +
            '<th class="numero">Valor</th></tr></thead><tbody>' + linhas + '</tbody></table></div>'
        : '<p class="texto-menor">Nenhum item detalhado neste pedido.</p>');
  }

  function acompanharPedido(evento) {
    evento.preventDefault();
    exibirAlerta($('erro-acompanhar'), '');
    $('resultado-acompanhar').innerHTML = '';

    var numero = $('acomp-numero').value.trim();
    var telefone = $('acomp-telefone').value.trim();
    if (!numero) {
      exibirAlerta($('erro-acompanhar'), 'Informe o número do pedido.');
      return;
    }
    if (somenteDigitos(telefone).length < 10) {
      exibirAlerta($('erro-acompanhar'),
        'Informe o telefone usado no pedido, com DDD (ao menos 10 dígitos).');
      return;
    }
    if (typeof VD.api !== 'function') {
      exibirAlerta($('erro-acompanhar'),
        'A consulta online não está disponível no momento. Fale com a loja pelo WhatsApp.');
      return;
    }
    var btn = $('btn-acompanhar');
    btn.disabled = true;
    btn.textContent = 'Buscando…';

    VD.api('acompanharPedido', { numero: numero, telefone: telefone })
      .then(function (resposta) {
        var pedido = (resposta && resposta.pedido) ? resposta.pedido : resposta;
        if (!pedido || typeof pedido !== 'object' || pedido.numero == null && !pedido.status) {
          exibirAlerta($('erro-acompanhar'),
            'Pedido não encontrado. Confira o número e o telefone e tente de novo.');
          return;
        }
        renderizarAcompanhamento(pedido);
      })
      .catch(function (erro) {
        exibirAlerta($('erro-acompanhar'), mensagemErro(erro,
          'Não foi possível consultar o pedido agora. Confira os dados e tente de novo.'));
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Buscar pedido';
      });
  }

  /* ---------- abas ---------- */

  function ativarAba(nome) {
    document.querySelectorAll('.aba[data-aba]').forEach(function (aba) {
      var ativa = aba.dataset.aba === nome;
      aba.classList.toggle('ativa', ativa);
      aba.setAttribute('aria-selected', ativa ? 'true' : 'false');
    });
    mostrar($('secao-orcamento'), nome === 'orcamento');
    mostrar($('secao-acompanhar'), nome === 'acompanhar');
  }

  /* ---------- catálogo ---------- */

  function carregarCatalogo() {
    if (typeof VD.api !== 'function') {
      mostrar($('aviso-offline'), true);
      return;
    }
    VD.api('catalogo')
      .then(function (catalogo) {
        catalogo = catalogo || {};
        if (catalogo.precos != null) estado.precos = catalogo.precos;
        if (catalogo.ferragens != null) estado.ferragens = catalogo.ferragens;
        montarFerragens();
        recalcularCarrinho();
        renderizarCarrinho();
        atualizarPreview();
      })
      .catch(function () {
        estado.precos = VD.PRECOS_PADRAO || estado.precos;
        estado.ferragens = VD.FERRAGENS_PADRAO || estado.ferragens;
        mostrar($('aviso-offline'), true);
        montarFerragens();
        recalcularCarrinho();
        renderizarCarrinho();
        atualizarPreview();
      });
  }

  /* ---------- inicialização ---------- */

  function iniciar() {
    var nomeLoja = CFG.LOJA_NOME || 'Vidraçaria';
    $('loja-nome').textContent = nomeLoja;
    document.title = nomeLoja + ' — Orçamento e acompanhamento';
    var sub = [];
    if (CFG.LOJA_ENDERECO) sub.push(CFG.LOJA_ENDERECO);
    if (CFG.LOJA_WHATSAPP) sub.push('WhatsApp: ' + CFG.LOJA_WHATSAPP);
    $('loja-endereco').textContent = sub.join(' · ');
    $('rodape-texto').textContent = nomeLoja +
      (CFG.LOJA_ENDERECO ? ' · ' + CFG.LOJA_ENDERECO : '') +
      ' · Orçamentos válidos por 15 dias.';

    montarProdutos();
    montarSelectsBasicos();
    selecionarProduto(estado.produto, true);
    renderizarCarrinho();

    ['campo-tipo', 'campo-espessura', 'campo-cor', 'campo-acabamento',
     'campo-largura', 'campo-altura', 'campo-furos', 'campo-quantidade',
     'campo-ferragem', 'campo-instalacao', 'campo-obs'].forEach(function (id) {
      $(id).addEventListener('input', atualizarPreview);
      $(id).addEventListener('change', atualizarPreview);
    });

    $('form-item').addEventListener('submit', aoEnviarItem);
    $('btn-cancelar-edicao').addEventListener('click', limparFormularioItem);
    $('btn-enviar').addEventListener('click', enviarPedido);
    $('btn-pdf').addEventListener('click', imprimirOrcamento);
    $('btn-whatsapp').addEventListener('click', abrirWhatsApp);
    $('btn-copiar').addEventListener('click', copiarOrcamento);

    // Sliders sincronizados com os campos numéricos do vão.
    [['slider-largura', 'campo-largura'], ['slider-altura', 'campo-altura']].forEach(function (par) {
      $(par[0]).addEventListener('input', function () {
        $(par[1]).value = $(par[0]).value;
        atualizarPreview();
      });
      $(par[1]).addEventListener('input', sincronizarSliders);
    });
    sincronizarSliders();

    // Troca manual de cor/acabamento desfaz a opção escolhida no cartão.
    ['campo-cor', 'campo-acabamento'].forEach(function (id) {
      $(id).addEventListener('change', function () {
        if (!estado.aplicandoOpcao && estado.opcao) { estado.opcao = null; atualizarPreview(); }
      });
    });

    $('pix-desconto').value = estado.pixPct;
    $('pix-desconto').addEventListener('input', function () {
      var v = Number($('pix-desconto').value);
      estado.pixPct = isFinite(v) ? Math.min(100, Math.max(0, v)) : 0;
      renderizarCarrinho();
      atualizarPreview();
    });
    $('parcelas-select').addEventListener('change', function () {
      estado.parcelas = Number($('parcelas-select').value) || 1;
      renderizarCarrinho();
    });
    $('form-acompanhar').addEventListener('submit', acompanharPedido);
    document.querySelectorAll('.aba[data-aba]').forEach(function (aba) {
      aba.addEventListener('click', function () { ativarAba(aba.dataset.aba); });
    });

    carregarCatalogo();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
