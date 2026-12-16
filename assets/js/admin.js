/* Painel administrativo da vidraçaria — HTML/CSS/JS puro.
   Depende de config.js, comum.js, api.js e metricas.js (contrato VD). */
(function () {
  'use strict';

  var VD = window.VD || {};
  var CFG = window.VD_CONFIG || {};
  var STATUS = VD.STATUS || ['Novo', 'Orçado', 'Aprovado', 'Em produção', 'Pronto', 'Em instalação', 'Entregue', 'Cancelado'];
  var DESCONTO_MAX = VD.DESCONTO_MAX || { administrador: 30, vendedor: 10, producao: 0, instalador: 0 };

  /* ---------------- estado ---------------- */
  var estado = {
    usuario: null,
    pedidos: [],
    clientes: [],
    estoque: [],
    eventos: [],
    usuarios: [],
    precos: {},
    ferragens: [],
    visao: 'kanban',
    abaAtual: 'pedidos',
    carregado: {},
    financeiro: null,       // financeiro do pedido selecionado
    financeiroNumero: null
  };

  /* ---------------- utilidades ---------------- */
  function $(id) { return document.getElementById(id); }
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
  function fmtData(v) {
    if (!v) return '—';
    if (typeof VD.fmtData === 'function') return VD.fmtData(v);
    var p = String(v).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(v);
  }
  function fmtDataHora(v) {
    if (!v) return '—';
    if (typeof VD.fmtDataHora === 'function') return VD.fmtDataHora(v);
    return fmtData(v) + ' ' + String(v).slice(11, 16);
  }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(',', '.')); return isNaN(n) ? 0 : n; }
  function hojeISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function somarDias(isoData, dias) {
    var p = String(isoData).slice(0, 10).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + dias);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function listaDe(resposta, chaves) {
    if (Array.isArray(resposta)) return resposta;
    if (resposta && typeof resposta === 'object') {
      for (var i = 0; i < chaves.length; i++) {
        if (Array.isArray(resposta[chaves[i]])) return resposta[chaves[i]];
      }
    }
    return [];
  }
  function opcaoValor(o) { return (o && typeof o === 'object') ? (o.id != null ? o.id : (o.nome != null ? o.nome : o.label)) : o; }
  function opcaoRotulo(o) { return (o && typeof o === 'object') ? (o.nome != null ? o.nome : (o.label != null ? o.label : o.id)) : o; }
  function opcoesHTML(lista, selecionado, vazio) {
    var html = vazio ? '<option value="">' + esc(vazio) + '</option>' : '';
    (lista || []).forEach(function (o) {
      var v = opcaoValor(o);
      html += '<option value="' + esc(v) + '"' + (String(v) === String(selecionado) ? ' selected' : '') + '>' + esc(opcaoRotulo(o)) + '</option>';
    });
    return html;
  }
  var CLASSE_STATUS = {
    'Novo': 'st-novo', 'Orçado': 'st-orcado', 'Aprovado': 'st-aprovado',
    'Em produção': 'st-producao', 'Pronto': 'st-pronto', 'Em instalação': 'st-instalacao',
    'Entregue': 'st-entregue', 'Cancelado': 'st-cancelado'
  };
  function badgeStatus(status) {
    return '<span class="badge ' + (CLASSE_STATUS[status] || '') + '">' + esc(status || '—') + '</span>';
  }
  function alerta(mensagem, tipo) {
    var caixa = $('alerta-global');
    caixa.className = 'alerta ' + (tipo === 'sucesso' ? 'alerta-sucesso' : 'alerta-erro');
    caixa.textContent = mensagem;
    caixa.classList.remove('oculto');
    window.clearTimeout(alerta._t);
    alerta._t = window.setTimeout(function () { caixa.classList.add('oculto'); }, 7000);
    caixa.scrollIntoView({ block: 'nearest' });
  }
  function erroApi(e, contexto) {
    alerta((contexto ? contexto + ': ' : '') + ((e && e.message) || 'Erro inesperado. Tente novamente.'));
  }
  function api(acao, dados) {
    if (typeof VD.api !== 'function') return Promise.reject(new Error('API não carregada (api.js).'));
    return VD.api(acao, dados || {});
  }

  /* ---------------- permissões ---------------- */
  function perfil() { return (estado.usuario && estado.usuario.perfil) || ''; }
  function ehAdmin() { return perfil() === 'administrador'; }
  function veValores() { return perfil() === 'administrador' || perfil() === 'vendedor'; }
  function limiteDesconto() {
    var v = DESCONTO_MAX[perfil()];
    return v == null ? 0 : Number(v);
  }
  var ABAS = [
    { id: 'pedidos', rotulo: 'Pedidos', perfis: ['administrador', 'vendedor', 'producao', 'instalador'] },
    { id: 'agenda', rotulo: 'Agenda', perfis: ['administrador', 'vendedor', 'producao', 'instalador'] },
    { id: 'clientes', rotulo: 'Clientes', perfis: ['administrador', 'vendedor'] },
    { id: 'produtos', rotulo: 'Produtos e preços', perfis: ['administrador', 'vendedor'] },
    { id: 'estoque', rotulo: 'Estoque', perfis: ['administrador', 'vendedor'] },
    { id: 'financeiro', rotulo: 'Financeiro', perfis: ['administrador', 'vendedor'] },
    { id: 'metricas', rotulo: 'Métricas', perfis: ['administrador', 'vendedor'] },
    { id: 'usuarios', rotulo: 'Usuários', perfis: ['administrador'] }
  ];
  function abasPermitidas() {
    return ABAS.filter(function (a) { return a.perfis.indexOf(perfil()) >= 0; });
  }

  /* ---------------- sessão / login ---------------- */
  function sessaoAtual() {
    try {
      var s = VD.sessao && VD.sessao.get && VD.sessao.get();
      if (!s) return null;
      if (s.usuario) return s.usuario;
      if (s.nome || s.email) return s;
      return null;
    } catch (e) { return null; }
  }
  function guardarSessao(token, usuario) {
    if (!VD.sessao || !VD.sessao.set) return;
    VD.sessao.set({ token: token, usuario: usuario });
    if (!sessaoAtual()) { try { VD.sessao.set(token, usuario); } catch (e) { /* mantém a primeira forma */ } }
  }

  function mostrarLogin() {
    estado.usuario = null;
    $('tela-login').classList.remove('oculto');
    $('tela-app').classList.add('oculto');
    $('topo-usuario').classList.add('oculto');
    var dica = $('dica-demo');
    if (!CFG.API_URL) {
      dica.innerHTML = '<p><strong>Usuários demo</strong> (modo local, sem API):</p><ul>' +
        '<li>Administrador — admin@vidracaria.local / admin123</li>' +
        '<li>Vendedor — vendedor@vidracaria.local / venda123</li>' +
        '<li>Produção — producao@vidracaria.local / prod123</li>' +
        '<li>Instalador — instalador@vidracaria.local / inst123</li></ul>';
      dica.classList.remove('oculto');
    } else {
      dica.classList.add('oculto');
    }
  }

  function entrar(usuario) {
    estado.usuario = usuario;
    $('tela-login').classList.add('oculto');
    $('tela-app').classList.remove('oculto');
    $('topo-usuario').classList.remove('oculto');
    $('usuario-info').textContent = (usuario.nome || usuario.email || '') + ' (' + (usuario.perfil || '') + ')';
    var btnDemo = $('btn-demo-reset');
    if (!CFG.API_URL && typeof VD.demoReset === 'function') btnDemo.classList.remove('oculto');
    else btnDemo.classList.add('oculto');
    $('btn-novo-pedido').classList.toggle('oculto', !veValores());
    renderAbas();
    preencherFiltrosPedidos();
    carregarBase().then(function () { abrirAba('pedidos'); });
  }

  function renderAbas() {
    $('abas').innerHTML = abasPermitidas().map(function (a) {
      return '<button type="button" class="aba" data-aba="' + a.id + '">' + esc(a.rotulo) + '</button>';
    }).join('');
    Array.prototype.forEach.call($('abas').querySelectorAll('.aba'), function (botao) {
      botao.addEventListener('click', function () { abrirAba(botao.getAttribute('data-aba')); });
    });
  }

  function abrirAba(id) {
    var permitidas = abasPermitidas().map(function (a) { return a.id; });
    if (permitidas.indexOf(id) < 0) id = permitidas[0] || 'pedidos';
    estado.abaAtual = id;
    Array.prototype.forEach.call(document.querySelectorAll('.painel-aba'), function (painel) {
      painel.classList.toggle('oculto', painel.id !== 'painel-' + id);
    });
    Array.prototype.forEach.call($('abas').querySelectorAll('.aba'), function (botao) {
      botao.classList.toggle('ativa', botao.getAttribute('data-aba') === id);
    });
    if (id === 'pedidos') renderPedidos();
    if (id === 'agenda') carregarAgenda();
    if (id === 'clientes') carregarClientes();
    if (id === 'produtos') renderProdutos();
    if (id === 'estoque') carregarEstoque();
    if (id === 'financeiro') renderFinanceiro();
    if (id === 'usuarios') carregarUsuarios();
    if (id === 'metricas') {
      if (window.VDMetricas && typeof window.VDMetricas.render === 'function') {
        window.VDMetricas.render($('metricas-conteudo'), VD.api);
      } else {
        $('metricas-conteudo').innerHTML = '<div class="alerta alerta-erro">Módulo de métricas não carregado.</div>';
      }
    }
  }

  /* ---------------- carregamento base ---------------- */
  function carregarBase() {
    return Promise.all([
      api('catalogo').then(function (r) {
        estado.precos = (r && r.precos) || {};
        estado.ferragens = listaDe(r, ['ferragens']);
        estado.catalogoCodificado = (r && r.catalogoCodificado) || VD.CATALOGO_FERRAGENS || [];
      }).catch(function (e) { erroApi(e, 'Catálogo'); }),
      carregarPedidos()
    ]);
  }
  function carregarPedidos() {
    return api('listarPedidos').then(function (r) {
      estado.pedidos = listaDe(r, ['pedidos']);
      if (estado.abaAtual === 'pedidos') renderPedidos();
      if (estado.abaAtual === 'financeiro') renderFinanceiro();
    }).catch(function (e) { erroApi(e, 'Pedidos'); });
  }
  function pedidoPorNumero(numero) {
    return estado.pedidos.filter(function (p) { return String(p.numero) === String(numero); })[0] || null;
  }

  /* Cálculo local de prévia (reusa VD.calcularPedido quando disponível) */
  function tentarCalcular(itens, descontoPct) {
    if (typeof VD.calcularPedido !== 'function') return null;
    var tentativas = [
      function () { return VD.calcularPedido(itens, descontoPct, estado.precos, estado.ferragens); },
      function () { return VD.calcularPedido({ itens: itens, descontoPct: descontoPct }, estado.precos, estado.ferragens); },
      function () { return VD.calcularPedido(itens, descontoPct); }
    ];
    for (var i = 0; i < tentativas.length; i++) {
      try {
        var r = tentativas[i]();
        if (typeof r === 'number' && isFinite(r)) return { total: r };
        if (r && typeof r === 'object' && (r.total != null || r.subtotal != null)) return r;
      } catch (e) { /* tenta a próxima assinatura */ }
    }
    return null;
  }
  function descricaoItem(item) {
    if (typeof VD.descricaoItem === 'function') {
      try { var d = VD.descricaoItem(item); if (d) return d; } catch (e) { /* usa a descrição própria */ }
    }
    var partes = [item.produto, item.tipo, item.espessura ? item.espessura + ' mm' : '', item.cor, item.acabamento];
    if (item.largura && item.altura) partes.push(item.largura + ' × ' + item.altura + ' m');
    return partes.filter(Boolean).join(' · ');
  }
  function nomeFerragem(id) {
    if (id == null || id === '') return '—';
    var f = estado.ferragens.filter(function (x) { return String(opcaoValor(x)) === String(id); })[0];
    return f ? opcaoRotulo(f) : String(id);
  }

  /* ---------------- Pedidos: filtros ---------------- */
  function preencherFiltrosPedidos() {
    $('f-status').innerHTML = '<option value="">Todos</option>' + opcoesHTML(STATUS, '');
    $('f-produto').innerHTML = '<option value="">Todos</option>' + opcoesHTML(VD.PRODUTOS || [], '');
  }
  function pedidosFiltrados() {
    var busca = $('f-busca').value.trim().toLowerCase();
    var inicio = $('f-inicio').value, fim = $('f-fim').value;
    var status = $('f-status').value, produto = $('f-produto').value;
    var vendedor = $('f-vendedor').value.trim().toLowerCase();
    return estado.pedidos.filter(function (p) {
      var cliente = p.cliente || {};
      if (busca) {
        var alvo = [p.numero, cliente.nome, cliente.telefone].join(' ').toLowerCase();
        if (alvo.indexOf(busca) < 0) return false;
      }
      var criado = String(p.criadoEm || '').slice(0, 10);
      if (inicio && criado < inicio) return false;
      if (fim && criado > fim) return false;
      if (status && p.status !== status) return false;
      if (produto && !(p.itens || []).some(function (i) { return String(i.produto) === String(produto); })) return false;
      if (vendedor && String(p.vendedor || '').toLowerCase().indexOf(vendedor) < 0) return false;
      return true;
    });
  }
  function estaAtrasado(p) {
    return p.prazoEntrega && String(p.prazoEntrega).slice(0, 10) < hojeISO() &&
      p.status !== 'Entregue' && p.status !== 'Cancelado';
  }
  function prazoHTML(p) {
    if (!p.prazoEntrega) return '<span class="texto-menor">sem prazo</span>';
    var atrasado = estaAtrasado(p);
    return '<span class="' + (atrasado ? 'atrasado' : '') + '">Prazo: ' + esc(fmtData(p.prazoEntrega)) +
      (atrasado ? ' (atrasado)' : '') + '</span>';
  }

  function renderPedidos() {
    var pedidos = pedidosFiltrados();
    $('pedidos-resumo').textContent = pedidos.length + ' pedido(s) — visão em ' +
      (estado.visao === 'kanban' ? 'Kanban (arraste os cards entre as colunas)' : 'lista') + '.';
    $('btn-visao').textContent = estado.visao === 'kanban' ? 'Ver em lista' : 'Ver em Kanban';
    $('pedidos-conteudo').innerHTML = estado.visao === 'kanban' ? kanbanHTML(pedidos) : listaHTML(pedidos);
    ligarEventosPedidos();
  }

  function cardHTML(p) {
    var cliente = p.cliente || {};
    return '<article class="kanban-card" draggable="true" data-numero="' + esc(p.numero) + '">' +
      '<strong>Pedido ' + esc(p.numero) + '</strong><br>' +
      esc(cliente.nome || '—') + '<br>' +
      (veValores() ? '<span class="valor">' + esc(fmtBRL(p.total)) + '</span><br>' : '') +
      prazoHTML(p) + '<br>' +
      '<span class="texto-menor">' + esc((p.itens || []).length) + ' item(ns)' +
      (p.vendedor ? ' · ' + esc(p.vendedor) : '') + '</span><br>' +
      '<button type="button" class="btn btn-secundario btn-pequeno" data-detalhe="' + esc(p.numero) + '">Detalhes</button>' +
      '</article>';
  }
  function kanbanHTML(pedidos) {
    return '<div class="kanban">' + STATUS.map(function (status) {
      var daColuna = pedidos.filter(function (p) { return p.status === status; });
      return '<div class="kanban-coluna" data-status="' + esc(status) + '">' +
        '<h3>' + badgeStatus(status) + ' <span class="texto-menor">(' + daColuna.length + ')</span></h3>' +
        daColuna.map(cardHTML).join('') +
        '</div>';
    }).join('') + '</div>';
  }
  function listaHTML(pedidos) {
    if (!pedidos.length) return '<p class="texto-menor">Nenhum pedido encontrado com esses filtros.</p>';
    var linhas = pedidos.map(function (p) {
      var cliente = p.cliente || {};
      return '<tr>' +
        '<td><strong>' + esc(p.numero) + '</strong></td>' +
        '<td>' + esc(cliente.nome || '—') + '<br><span class="texto-menor">' + esc(cliente.telefone || '') + '</span></td>' +
        '<td>' + esc(fmtData(p.criadoEm)) + '</td>' +
        '<td>' + badgeStatus(p.status) + '</td>' +
        '<td>' + prazoHTML(p) + '</td>' +
        '<td>' + esc(p.vendedor || '—') + '</td>' +
        (veValores() ? '<td class="valor">' + esc(fmtBRL(p.total)) + '</td>' : '') +
        '<td><div class="linha-acoes">' +
          '<button type="button" class="btn btn-secundario btn-pequeno" data-detalhe="' + esc(p.numero) + '">Detalhes</button>' +
          '<button type="button" class="btn btn-secundario btn-pequeno" data-ordem="' + esc(p.numero) + '">Ordem de produção</button>' +
          (veValores() ? '<button type="button" class="btn btn-secundario btn-pequeno" data-whats="' + esc(p.numero) + '">WhatsApp</button>' : '') +
        '</div></td></tr>';
    }).join('');
    return '<div class="tabela-rolavel"><table class="tabela"><thead><tr>' +
      '<th>Número</th><th>Cliente</th><th>Criado em</th><th>Status</th><th>Prazo</th><th>Vendedor</th>' +
      (veValores() ? '<th>Total</th>' : '') + '<th>Ações</th></tr></thead><tbody>' + linhas + '</tbody></table></div>';
  }

  function ligarEventosPedidos() {
    var raiz = $('pedidos-conteudo');
    Array.prototype.forEach.call(raiz.querySelectorAll('[data-detalhe]'), function (b) {
      b.addEventListener('click', function () { abrirDetalhe(b.getAttribute('data-detalhe')); });
    });
    Array.prototype.forEach.call(raiz.querySelectorAll('[data-ordem]'), function (b) {
      b.addEventListener('click', function () {
        var p = pedidoPorNumero(b.getAttribute('data-ordem'));
        if (p) imprimirOrdem(p);
      });
    });
    Array.prototype.forEach.call(raiz.querySelectorAll('[data-whats]'), function (b) {
      b.addEventListener('click', function () {
        var p = pedidoPorNumero(b.getAttribute('data-whats'));
        if (p) abrirWhatsApp(p);
      });
    });
    // Arrastar e soltar (HTML5) entre colunas do Kanban
    Array.prototype.forEach.call(raiz.querySelectorAll('.kanban-card'), function (card) {
      card.addEventListener('dragstart', function (ev) {
        card.classList.add('arrastando');
        ev.dataTransfer.setData('text/plain', card.getAttribute('data-numero'));
        ev.dataTransfer.effectAllowed = 'move';
      });
      card.addEventListener('dragend', function () { card.classList.remove('arrastando'); });
    });
    Array.prototype.forEach.call(raiz.querySelectorAll('.kanban-coluna'), function (coluna) {
      coluna.addEventListener('dragover', function (ev) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        coluna.classList.add('arrastando-sobre');
      });
      coluna.addEventListener('dragleave', function () { coluna.classList.remove('arrastando-sobre'); });
      coluna.addEventListener('drop', function (ev) {
        ev.preventDefault();
        coluna.classList.remove('arrastando-sobre');
        var numero = ev.dataTransfer.getData('text/plain');
        var novoStatus = coluna.getAttribute('data-status');
        var pedido = pedidoPorNumero(numero);
        if (!pedido || pedido.status === novoStatus) return;
        mudarStatus(pedido, novoStatus);
      });
    });
  }

  function mudarStatus(pedido, novoStatus) {
    var mudancas = { status: novoStatus };
    if (novoStatus === 'Cancelado') {
      var motivo = window.prompt('Motivo do cancelamento do pedido ' + pedido.numero + ':');
      if (motivo === null) { renderPedidos(); return; }
      mudancas.motivoCancelamento = motivo.trim();
    }
    api('atualizarPedido', { numero: pedido.numero, mudancas: mudancas })
      .then(function () {
        alerta('Pedido ' + pedido.numero + ' movido para "' + novoStatus + '".', 'sucesso');
        return carregarPedidos();
      })
      .catch(function (e) {
        erroApi(e, 'Não foi possível mudar o status');
        return carregarPedidos();
      });
  }

  /* ---------------- Modal genérico ---------------- */
  function abrirModal(html) {
    $('modal-raiz').innerHTML =
      '<div class="modal-fundo"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    var fundo = $('modal-raiz').querySelector('.modal-fundo');
    fundo.addEventListener('click', function (ev) { if (ev.target === fundo) fecharModal(); });
    return $('modal-raiz').querySelector('.modal');
  }
  function fecharModal() { $('modal-raiz').innerHTML = ''; }

  /* ---------------- Detalhe do pedido ---------------- */
  function abrirDetalhe(numero) {
    var p = pedidoPorNumero(numero);
    if (!p) { alerta('Pedido ' + numero + ' não encontrado.'); return; }
    var cliente = p.cliente || {};
    var fin = p.financeiro || {};
    var parcelas = fin.parcelas || [];
    var recebido = num(fin.entrada) + parcelas.filter(function (x) { return x.pagoEm; })
      .reduce(function (s, x) { return s + num(x.valor); }, 0);
    var itens = JSON.parse(JSON.stringify(p.itens || []));

    var modal = abrirModal(
      '<h2>Pedido ' + esc(p.numero) + ' ' + badgeStatus(p.status) + '</h2>' +
      '<p class="texto-menor">Criado em ' + esc(fmtDataHora(p.criadoEm)) +
        (p.atualizadoEm ? ' · atualizado em ' + esc(fmtDataHora(p.atualizadoEm)) : '') +
        (p.aprovadoEm ? ' · aprovado em ' + esc(fmtData(p.aprovadoEm)) : '') +
        (p.entregueEm ? ' · entregue em ' + esc(fmtData(p.entregueEm)) : '') + '</p>' +

      '<h3>Cliente</h3><div class="form-grid">' +
      '<label>Nome <input id="d-cl-nome" value="' + esc(cliente.nome || '') + '"></label>' +
      '<label>Telefone <input id="d-cl-telefone" value="' + esc(cliente.telefone || '') + '"></label>' +
      '<label>E-mail <input id="d-cl-email" type="email" value="' + esc(cliente.email || '') + '"></label>' +
      '<label>Endereço <input id="d-cl-endereco" value="' + esc(cliente.endereco || '') + '"></label>' +
      '<label>Cód. cliente <input id="d-cl-codigo" value="' + esc(cliente.codigo || '') + '"></label>' +
      '<label>CPF/CNPJ <input id="d-cl-doc" value="' + esc(cliente.cpfCnpj || '') + '"></label>' +
      '<label>Bairro <input id="d-cl-bairro" value="' + esc(cliente.bairro || '') + '"></label>' +
      '<label>Cidade <input id="d-cl-cidade" value="' + esc(cliente.cidade || '') + '"></label>' +
      '<label>CEP <input id="d-cl-cep" value="' + esc(cliente.cep || '') + '"></label>' +
      '<label>Rota <input id="d-cl-rota" value="' + esc(cliente.rota || '') + '"></label></div>' +
      '<h3>Projeto</h3><div class="form-grid">' +
      '<label>Referência (Y-...) <input id="d-proj-ref" value="' + esc((p.projeto || {}).referencia || p.referenciaCliente || '') + '"></label>' +
      '<label>Projetista <input id="d-proj-projetista" value="' + esc((p.projeto || {}).projetista || p.projetista || '') + '"></label>' +
      '<label>Modelo <input id="d-proj-modelo" value="' + esc((p.projeto || {}).modelo || '') + '"></label>' +
      '<label>Nº projeto <input id="d-proj-numero" value="' + esc((p.projeto || {}).numeroProjeto || '') + '"></label>' +
      '<label>Data de entrega <input id="d-proj-entrega" type="date" value="' + esc((p.projeto || {}).dataEntrega || p.prazoEntrega || '') + '"></label>' +
      '<label>Vendedor(a) <input id="d-proj-vendedor" value="' + esc((p.projeto || {}).vendedor || p.vendedor || '') + '"></label>' +
      '<label>Nº cliente <input id="d-proj-numcli" value="' + esc((p.projeto || {}).numeroCliente || cliente.codigo || '') + '"></label>' +
      '<label>Impresso deste lado <input id="d-proj-lado" type="checkbox"' + ((p.projeto || {}).impressoDesteLado ? ' checked' : '') + '></label>' +
      '<label>Impresso oposto <input id="d-proj-oposto" type="checkbox"' + ((p.projeto || {}).impressoOposto ? ' checked' : '') + '></label></div>' +

      '<h3>Itens</h3><div class="tabela-rolavel"><table class="tabela"><thead><tr>' +
      '<th>Descrição</th><th>Vão / peças (mm)</th><th>Qtd.</th>' + (veValores() ? '<th>Total</th>' : '') + '<th></th>' +
      '</tr></thead><tbody id="d-itens"></tbody></table></div>' +

      '<div class="form-grid">' +
      (veValores()
        ? '<label>Desconto % <span class="texto-menor">(seu limite: ' + limiteDesconto() + '%)</span>' +
          '<input id="d-desconto" type="number" min="0" max="' + limiteDesconto() + '" step="0.1" value="' + esc(p.descontoPct || 0) + '"></label>'
        : '') +
      '<label>Prazo de entrega <input id="d-prazo" type="date" value="' + esc(String(p.prazoEntrega || '').slice(0, 10)) + '"></label>' +
      '<label>Vendedor <input id="d-vendedor" value="' + esc(p.vendedor || '') + '"></label>' +
      '<label>Status <select id="d-status">' + opcoesHTML(STATUS, p.status) + '</select></label>' +
      '<label>Motivo do cancelamento <input id="d-motivo" value="' + esc(p.motivoCancelamento || '') + '"></label>' +
      '<label>Retrabalho — itens refeitos <input id="d-retrabalho" type="number" min="0" step="1" value="' + esc(p.retrabalhoItens || 0) + '"></label>' +
      (p.itensProduzidos != null
        ? '<label>Itens produzidos <input id="d-produzidos" type="number" min="0" step="1" value="' + esc(p.itensProduzidos) + '"></label>'
        : '') +
      '</div>' +

      (veValores()
        ? '<p>Subtotal: <span class="valor">' + esc(fmtBRL(p.subtotal)) + '</span> · ' +
          'Desconto: <span class="valor">' + esc(fmtBRL(p.descontoValor)) + '</span> · ' +
          '<strong>Total: <span class="valor" id="d-total">' + esc(fmtBRL(p.total)) + '</span></strong>' +
          (ehAdmin() && p.custoTotal != null ? ' · Custo: <span class="valor">' + esc(fmtBRL(p.custoTotal)) + '</span>' : '') +
          '</p>' +
          '<h3>Financeiro (resumo)</h3><p class="texto-menor">Entrada: ' + esc(fmtBRL(fin.entrada)) +
          ' · Forma: ' + esc(fin.formaPagamento || '—') +
          ' · Parcelas: ' + parcelas.length +
          ' · Recebido: ' + esc(fmtBRL(recebido)) +
          ' · Saldo: ' + esc(fmtBRL(num(p.total) - recebido)) + '</p>'
        : '') +

      '<h3>Histórico de alterações</h3>' +
      ((p.historico || []).length
        ? '<ul>' + p.historico.map(function (h) {
            return '<li><span class="texto-menor">' + esc(fmtDataHora(h.em)) + '</span> — ' +
              esc(h.usuario || '') + ': ' + esc(h.acao || '') +
              (h.detalhe ? ' <span class="texto-menor">(' + esc(h.detalhe) + ')</span>' : '') + '</li>';
          }).join('') + '</ul>'
        : '<p class="texto-menor">Sem alterações registradas.</p>') +

      '<div class="acoes linha-acoes">' +
      '<button type="button" class="btn btn-primario" id="d-salvar">Salvar alterações</button>' +
      '<button type="button" class="btn btn-secundario" id="d-ordem">Ordem de produção</button>' +
      (veValores() ? '<button type="button" class="btn btn-secundario" id="d-orcamento">Orçamento (imprimir/PDF)</button>' : '') +
      (veValores() ? '<button type="button" class="btn btn-secundario" id="d-whats">WhatsApp do cliente</button>' : '') +
      '<button type="button" class="btn btn-secundario" id="d-agendar">Agendar instalação</button>' +
      '<button type="button" class="btn btn-secundario" id="d-fechar">Fechar</button>' +
      '</div>'
    );

    function renderItensDetalhe() {
      modal.querySelector('#d-itens').innerHTML = itens.map(function (item, i) {
        return '<tr><td>' + esc(descricaoItem(item)) +
          (item.obs ? '<br><span class="texto-menor">' + esc(item.obs) + '</span>' : '') + '</td>' +
          '<td>Vão ' + esc((item.vao || {}).largura || item.largura || '—') + ' × ' + esc((item.vao || {}).altura || item.altura || '—') +
          (item.metragem != null ? '<br><span class="texto-menor">' + esc(VD.fmtMetragem(item.metragem)) + ' m² · ' + esc(item.numPecas || '') + ' peça(s)</span>' : '') +
          ((item.pecas || []).length ? '<br><span class="texto-menor">' + item.pecas.map(function (pc) { return pc.largura + '×' + pc.altura + ' X' + pc.quantidade; }).join(' · ') + '</span>' : '') +
          ((item.ferragensCodificadas || []).length ? '<br><span class="texto-menor">' + item.ferragensCodificadas.map(function (f) { return esc(f.codigo) + ' ×' + f.quantidade; }).join(' · ') + '</span>' : '') +
          '</td>' +
          '<td><input type="number" min="1" step="1" value="' + esc(item.quantidade || 1) + '" data-qtd="' + i + '" style="width:5rem"></td>' +
          (veValores() ? '<td class="valor">' + esc(fmtBRL(item.total)) + '</td>' : '') +
          '<td><button type="button" class="btn btn-perigo btn-pequeno" data-remover-item="' + i + '">Remover</button></td></tr>';
      }).join('') || '<tr><td colspan="5" class="texto-menor">Nenhum item.</td></tr>';
      Array.prototype.forEach.call(modal.querySelectorAll('[data-qtd]'), function (inp) {
        inp.addEventListener('change', function () {
          itens[Number(inp.getAttribute('data-qtd'))].quantidade = Math.max(1, num(inp.value));
          atualizarPreviaTotal();
        });
      });
      Array.prototype.forEach.call(modal.querySelectorAll('[data-remover-item]'), function (b) {
        b.addEventListener('click', function () {
          itens.splice(Number(b.getAttribute('data-remover-item')), 1);
          renderItensDetalhe();
          atualizarPreviaTotal();
        });
      });
    }
    function descontoAtual() {
      var inp = modal.querySelector('#d-desconto');
      return inp ? num(inp.value) : num(p.descontoPct);
    }
    function atualizarPreviaTotal() {
      var alvo = modal.querySelector('#d-total');
      if (!alvo) return;
      var calc = tentarCalcular(itens, descontoAtual());
      if (calc && calc.total != null) alvo.textContent = fmtBRL(calc.total);
    }
    renderItensDetalhe();
    var inpDesconto = modal.querySelector('#d-desconto');
    if (inpDesconto) inpDesconto.addEventListener('input', atualizarPreviaTotal);

    modal.querySelector('#d-fechar').addEventListener('click', fecharModal);
    modal.querySelector('#d-ordem').addEventListener('click', function () { imprimirOrdem(p); });
    var btnOrc = modal.querySelector('#d-orcamento');
    if (btnOrc) btnOrc.addEventListener('click', function () { imprimirOrcamento(p); });
    var btnWhats = modal.querySelector('#d-whats');
    if (btnWhats) btnWhats.addEventListener('click', function () { abrirWhatsApp(p); });
    modal.querySelector('#d-agendar').addEventListener('click', function () {
      fecharModal();
      abrirAba('agenda');
      $('ag-id').value = '';
      $('ag-pedido').value = p.numero;
      $('ag-endereco').value = cliente.endereco || '';
      if (perfil() === 'instalador') $('ag-instalador').value = estado.usuario.nome || '';
      $('ag-data').focus();
    });
    modal.querySelector('#d-salvar').addEventListener('click', function () {
      var desconto = descontoAtual();
      if (veValores() && desconto > limiteDesconto()) {
        alerta('Desconto de ' + desconto + '% acima do seu limite de ' + limiteDesconto() + '%.');
        return;
      }
      var status = modal.querySelector('#d-status').value;
      var motivo = modal.querySelector('#d-motivo').value.trim();
      if (status === 'Cancelado' && p.status !== 'Cancelado' && !motivo) {
        motivo = (window.prompt('Motivo do cancelamento:') || '').trim();
        modal.querySelector('#d-motivo').value = motivo;
      }
      var mudancas = {
        cliente: {
          nome: modal.querySelector('#d-cl-nome').value.trim(),
          telefone: modal.querySelector('#d-cl-telefone').value.trim(),
          email: modal.querySelector('#d-cl-email').value.trim(),
          endereco: modal.querySelector('#d-cl-endereco').value.trim(),
          codigo: modal.querySelector('#d-cl-codigo').value.trim(),
          cpfCnpj: modal.querySelector('#d-cl-doc').value.trim(),
          bairro: modal.querySelector('#d-cl-bairro').value.trim(),
          cidade: modal.querySelector('#d-cl-cidade').value.trim(),
          cep: modal.querySelector('#d-cl-cep').value.trim(),
          rota: modal.querySelector('#d-cl-rota').value.trim()
        },
        projeto: {
          referencia: modal.querySelector('#d-proj-ref').value.trim(),
          projetista: modal.querySelector('#d-proj-projetista').value.trim(),
          modelo: modal.querySelector('#d-proj-modelo').value.trim(),
          numeroProjeto: modal.querySelector('#d-proj-numero').value.trim(),
          dataEntrega: modal.querySelector('#d-proj-entrega').value,
          vendedor: modal.querySelector('#d-proj-vendedor').value.trim(),
          numeroCliente: modal.querySelector('#d-proj-numcli').value.trim(),
          impressoDesteLado: modal.querySelector('#d-proj-lado').checked,
          impressoOposto: modal.querySelector('#d-proj-oposto').checked
        },
        itens: itens,
        prazoEntrega: modal.querySelector('#d-prazo').value || null,
        vendedor: modal.querySelector('#d-vendedor').value.trim(),
        status: status,
        motivoCancelamento: motivo,
        retrabalhoItens: num(modal.querySelector('#d-retrabalho').value)
      };
      var inpProduzidos = modal.querySelector('#d-produzidos');
      if (inpProduzidos) mudancas.itensProduzidos = num(inpProduzidos.value);
      if (veValores()) {
        mudancas.descontoPct = desconto;
        var calc = tentarCalcular(itens, desconto);
        if (calc) {
          if (calc.subtotal != null) mudancas.subtotal = calc.subtotal;
          if (calc.descontoValor != null) mudancas.descontoValor = calc.descontoValor;
          if (calc.total != null) mudancas.total = calc.total;
          if (Array.isArray(calc.itens)) mudancas.itens = calc.itens;
        }
      }
      api('atualizarPedido', { numero: p.numero, mudancas: mudancas })
        .then(function () {
          alerta('Pedido ' + p.numero + ' salvo.', 'sucesso');
          fecharModal();
          return carregarPedidos();
        })
        .catch(function (e) { erroApi(e, 'Salvar pedido'); });
    });
  }

  /* ---------------- Novo pedido manual ---------------- */
  function itemNovoHTML() {
    return '<div class="item-novo"><div class="form-grid">' +
      '<label>Produto <select data-campo="produto">' + opcoesHTML(VD.PRODUTOS || [], '') + '</select></label>' +
      '<label>Tipo <select data-campo="tipo">' + opcoesHTML(VD.TIPOS || [], '') + '</select></label>' +
      '<label>Espessura <select data-campo="espessura">' + opcoesHTML(VD.ESPESSURAS || [], '') + '</select></label>' +
      '<label>Cor <select data-campo="cor">' + opcoesHTML(VD.CORES || [], '') + '</select></label>' +
      '<label>Acabamento <select data-campo="acabamento">' + opcoesHTML(VD.ACABAMENTOS || [], '') + '</select></label>' +
      '<label>Ferragem <select data-campo="ferragemId">' +
        '<option value="">Sem ferragem</option>' + opcoesHTML(estado.ferragens, '') + '</select></label>' +
      '<label>Largura do vão (mm) <input data-campo="largura" type="number" min="0" step="1" value="1000"></label>' +
      '<label>Altura do vão (mm) <input data-campo="altura" type="number" min="0" step="1" value="1000"></label>' +
      '<label>Ferragens codificadas (código:qtd, ex. HE-3530-PT:2, AG-035-PT:1) <input data-campo="codificadas" type="text"></label>' +
      '<label>Quantidade <input data-campo="quantidade" type="number" min="1" step="1" value="1"></label>' +
      '<label>Furos <input data-campo="furos" type="number" min="0" step="1" value="0"></label>' +
      '<label>Instalação <select data-campo="instalacao"><option value="sim">Com instalação</option><option value="nao">Sem instalação</option></select></label>' +
      '<label>Observações <input data-campo="obs" type="text"></label>' +
      '</div><button type="button" class="btn btn-perigo btn-pequeno" data-remover-novo>Remover item</button></div>';
  }
  function lerItensNovos(modal) {
    return Array.prototype.map.call(modal.querySelectorAll('.item-novo'), function (bloco) {
      function campo(nome) {
        var el = bloco.querySelector('[data-campo="' + nome + '"]');
        return el ? el.value : '';
      }
      var espessura = campo('espessura');
      return {
        produto: campo('produto'), tipo: campo('tipo'),
        espessura: isNaN(Number(espessura)) || espessura === '' ? espessura : Number(espessura),
        cor: campo('cor'), acabamento: campo('acabamento'),
        ferragemId: campo('ferragemId') || null,
        largura: num(campo('largura')), altura: num(campo('altura')),
        vao: { largura: num(campo('largura')), altura: num(campo('altura')) },
        ferragensCodificadas: campo('codificadas').split(',').map(function (parte) {
          var bits = parte.trim().split(':');
          return bits[0] ? { codigo: bits[0].trim(), quantidade: Math.max(1, num(bits[1]) || 1) } : null;
        }).filter(Boolean),
        quantidade: Math.max(1, num(campo('quantidade'))),
        furos: num(campo('furos')),
        instalacao: campo('instalacao') === 'sim',
        obs: campo('obs').trim()
      };
    });
  }
  function abrirNovoPedido() {
    var modal = abrirModal(
      '<h2>Novo pedido manual</h2>' +
      '<h3>Cliente</h3><div class="form-grid">' +
      '<label>Nome <input id="n-cl-nome" required></label>' +
      '<label>Telefone <input id="n-cl-telefone"></label>' +
      '<label>E-mail <input id="n-cl-email" type="email"></label>' +
      '<label>Endereço <input id="n-cl-endereco"></label>' +
      '<label>Referência do projeto (Y-...) <input id="n-proj-ref"></label>' +
      '<label>Projetista <input id="n-proj-projetista"></label></div>' +
      '<h3>Itens</h3><div id="n-itens">' + itemNovoHTML() + '</div>' +
      '<button type="button" class="btn btn-secundario btn-pequeno" id="n-add-item">+ Adicionar item</button>' +
      '<div class="form-grid">' +
      '<label>Desconto % <span class="texto-menor">(seu limite: ' + limiteDesconto() + '%)</span>' +
      '<input id="n-desconto" type="number" min="0" max="' + limiteDesconto() + '" step="0.1" value="0"></label>' +
      '<label>Vendedor <input id="n-vendedor" value="' + esc(estado.usuario.nome || '') + '"></label>' +
      '<label>Prazo de entrega <input id="n-prazo" type="date"></label></div>' +
      '<p id="n-previa" class="valor"></p>' +
      '<div class="acoes linha-acoes">' +
      '<button type="button" class="btn btn-primario" id="n-salvar">Criar pedido</button>' +
      '<button type="button" class="btn btn-secundario" id="n-fechar">Cancelar</button></div>'
    );
    function previa() {
      var calc = tentarCalcular(lerItensNovos(modal), num(modal.querySelector('#n-desconto').value));
      modal.querySelector('#n-previa').textContent = calc
        ? 'Prévia — subtotal: ' + fmtBRL(calc.subtotal) + ' · desconto: ' + fmtBRL(calc.descontoValor) + ' · total: ' + fmtBRL(calc.total)
        : 'Prévia indisponível (cálculo local não retornou valores).';
    }
    function ligarItens() {
      Array.prototype.forEach.call(modal.querySelectorAll('[data-remover-novo]'), function (b) {
        b.onclick = function () {
          if (modal.querySelectorAll('.item-novo').length > 1) b.closest('.item-novo').remove();
          previa();
        };
      });
      Array.prototype.forEach.call(modal.querySelectorAll('#n-itens input, #n-itens select'), function (el) {
        el.oninput = previa; el.onchange = previa;
      });
    }
    ligarItens();
    previa();
    modal.querySelector('#n-desconto').addEventListener('input', previa);
    modal.querySelector('#n-add-item').addEventListener('click', function () {
      modal.querySelector('#n-itens').insertAdjacentHTML('beforeend', itemNovoHTML());
      ligarItens(); previa();
    });
    modal.querySelector('#n-fechar').addEventListener('click', fecharModal);
    modal.querySelector('#n-salvar').addEventListener('click', function () {
      var nome = modal.querySelector('#n-cl-nome').value.trim();
      if (!nome) { alerta('Informe o nome do cliente.'); return; }
      var desconto = num(modal.querySelector('#n-desconto').value);
      if (desconto > limiteDesconto()) {
        alerta('Desconto de ' + desconto + '% acima do seu limite de ' + limiteDesconto() + '%.');
        return;
      }
      var dados = {
        cliente: {
          nome: nome,
          telefone: modal.querySelector('#n-cl-telefone').value.trim(),
          email: modal.querySelector('#n-cl-email').value.trim(),
          endereco: modal.querySelector('#n-cl-endereco').value.trim()
        },
        itens: lerItensNovos(modal),
        projeto: {
          referencia: modal.querySelector('#n-proj-ref').value.trim(),
          projetista: modal.querySelector('#n-proj-projetista').value.trim()
        },
        descontoPct: desconto,
        vendedor: modal.querySelector('#n-vendedor').value.trim(),
        prazoEntrega: modal.querySelector('#n-prazo').value || null
      };
      api('criarPedido', dados)
        .then(function (r) {
          alerta('Pedido ' + ((r && r.numero) || '') + ' criado' +
            (r && r.total != null ? ' — total ' + fmtBRL(r.total) : '') + '.', 'sucesso');
          fecharModal();
          return carregarPedidos();
        })
        .catch(function (e) { erroApi(e, 'Criar pedido'); });
    });
  }

  /* ---------------- Impressão e WhatsApp ---------------- */
  function itensImpressaoHTML(p, comValores) {
    var linhas = (p.itens || []).map(function (item) {
      return '<tr><td>' + esc(descricaoItem(item)) + '</td>' +
        '<td>' + esc(item.largura || '—') + ' × ' + esc(item.altura || '—') + ' m</td>' +
        '<td>' + esc(item.tipo || '—') + '</td>' +
        '<td>' + esc(item.espessura != null ? item.espessura + ' mm' : '—') + '</td>' +
        '<td>' + esc(item.cor || '—') + '</td>' +
        '<td>' + esc(item.acabamento || '—') + '</td>' +
        '<td>' + esc(item.furos || 0) + '</td>' +
        '<td>' + esc(nomeFerragem(item.ferragemId)) + '</td>' +
        '<td>' + esc(item.quantidade || 1) + '</td>' +
        '<td>' + esc(item.obs || '') + '</td>' +
        (comValores ? '<td>' + esc(fmtBRL(item.total)) + '</td>' : '') + '</tr>';
    }).join('');
    return '<table><thead><tr><th>Item</th><th>Medidas</th><th>Tipo</th><th>Espessura</th><th>Cor</th>' +
      '<th>Acabamento</th><th>Furos</th><th>Ferragem</th><th>Qtd.</th><th>Obs.</th>' +
      (comValores ? '<th>Total</th>' : '') + '</tr></thead><tbody>' + linhas + '</tbody></table>';
  }
  function imprimir(html) {
    $('impressao').innerHTML = html;
    window.print();
  }
  function imprimirOrdem(p) {
    // Ordem de produção = folhas de projeto técnico, uma por item.
    imprimir((p.itens || []).map(function (item) {
      return VD.htmlFolhaProjeto(p, item);
    }).join(''));
  }
  function imprimirOrcamento(p) {
    imprimir(VD.htmlOrcamento(p));
  }
  function abrirWhatsApp(p) {
    var cliente = p.cliente || {};
    var digitos = String(cliente.telefone || '').replace(/\D/g, '');
    if (!digitos) { alerta('Cliente sem telefone cadastrado.'); return; }
    if (digitos.length === 10 || digitos.length === 11) digitos = '55' + digitos;
    var texto = 'Olá, ' + (cliente.nome || '') + '! Sobre o pedido ' + p.numero +
      ' da ' + (CFG.LOJA_NOME || 'vidraçaria') + ': status atual "' + (p.status || '') + '"' +
      (veValores() ? ', total de ' + fmtBRL(p.total) : '') +
      (p.prazoEntrega ? ', prazo de entrega ' + fmtData(p.prazoEntrega) : '') + '.';
    window.open('https://wa.me/' + digitos + '?text=' + encodeURIComponent(texto), '_blank');
  }

  /* ---------------- Agenda ---------------- */
  function carregarAgenda() {
    return api('agenda', { op: 'listar' }).then(function (r) {
      estado.eventos = listaDe(r, ['eventos', 'agenda', 'agendamentos']);
      renderAgenda();
    }).catch(function (e) { erroApi(e, 'Agenda'); });
  }
  function eventosVisiveis() {
    var eventos = estado.eventos.slice();
    if (perfil() === 'instalador') {
      var meuNome = String(estado.usuario.nome || '').trim().toLowerCase();
      eventos = eventos.filter(function (ev) {
        return String(ev.instalador || '').trim().toLowerCase() === meuNome;
      });
    }
    return eventos.sort(function (a, b) {
      return String(a.data + ' ' + (a.horaInicio || '')).localeCompare(String(b.data + ' ' + (b.horaInicio || '')));
    });
  }
  function renderAgenda() {
    var eventos = eventosVisiveis();
    if (!eventos.length) {
      $('agenda-lista').innerHTML = '<p class="texto-menor">Nenhum agendamento' +
        (perfil() === 'instalador' ? ' para você' : '') + '.</p>';
      return;
    }
    var ultimoDia = '';
    $('agenda-lista').innerHTML = eventos.map(function (ev) {
      var cabecalho = '';
      if (ev.data !== ultimoDia) {
        ultimoDia = ev.data;
        cabecalho = '<h3>' + esc(fmtData(ev.data)) + '</h3>';
      }
      var numero = ev.numero != null ? ev.numero : (ev.pedido != null ? ev.pedido : ev.numeroPedido);
      return cabecalho + '<div class="card"><strong>' + esc(ev.horaInicio || '') + '–' + esc(ev.horaFim || '') + '</strong>' +
        ' · Instalador: ' + esc(ev.instalador || '—') +
        (numero != null && numero !== '' ? ' · Pedido ' + esc(numero) : '') +
        (ev.endereco ? '<br>' + esc(ev.endereco) : '') +
        (ev.obs ? '<br><span class="texto-menor">' + esc(ev.obs) + '</span>' : '') +
        '<div class="linha-acoes">' +
        '<button type="button" class="btn btn-secundario btn-pequeno" data-editar-evento="' + esc(ev.id) + '">Editar</button>' +
        '<button type="button" class="btn btn-perigo btn-pequeno" data-excluir-evento="' + esc(ev.id) + '">Excluir</button>' +
        '</div></div>';
    }).join('');
    Array.prototype.forEach.call($('agenda-lista').querySelectorAll('[data-editar-evento]'), function (b) {
      b.addEventListener('click', function () {
        var ev = estado.eventos.filter(function (x) { return String(x.id) === b.getAttribute('data-editar-evento'); })[0];
        if (!ev) return;
        $('ag-id').value = ev.id || '';
        $('ag-pedido').value = ev.numero != null ? ev.numero : (ev.pedido || '');
        $('ag-instalador').value = ev.instalador || '';
        $('ag-data').value = String(ev.data || '').slice(0, 10);
        $('ag-inicio').value = ev.horaInicio || '';
        $('ag-fim').value = ev.horaFim || '';
        $('ag-endereco').value = ev.endereco || '';
        $('ag-obs').value = ev.obs || '';
        $('btn-agenda-cancelar').classList.remove('oculto');
      });
    });
    Array.prototype.forEach.call($('agenda-lista').querySelectorAll('[data-excluir-evento]'), function (b) {
      b.addEventListener('click', function () {
        if (!window.confirm('Excluir este agendamento?')) return;
        api('agenda', { op: 'excluir', id: b.getAttribute('data-excluir-evento') })
          .then(function () { alerta('Agendamento excluído.', 'sucesso'); return carregarAgenda(); })
          .catch(function (e) { erroApi(e, 'Excluir agendamento'); });
      });
    });
  }
  function limparFormAgenda() {
    ['ag-id', 'ag-pedido', 'ag-instalador', 'ag-data', 'ag-inicio', 'ag-fim', 'ag-endereco', 'ag-obs']
      .forEach(function (id) { $(id).value = ''; });
    $('btn-agenda-cancelar').classList.add('oculto');
  }
  function salvarAgenda(ev) {
    ev.preventDefault();
    var evento = {
      id: $('ag-id').value || undefined,
      numero: $('ag-pedido').value.trim(),
      pedido: $('ag-pedido').value.trim(),
      instalador: $('ag-instalador').value.trim(),
      data: $('ag-data').value,
      horaInicio: $('ag-inicio').value,
      horaFim: $('ag-fim').value,
      endereco: $('ag-endereco').value.trim(),
      obs: $('ag-obs').value.trim()
    };
    if (evento.horaFim <= evento.horaInicio) {
      alerta('A hora de término deve ser depois da hora de início.');
      return;
    }
    // Conflito no cliente: mesmo instalador, mesma data, horários sobrepostos
    var conflito = estado.eventos.filter(function (outro) {
      return String(outro.id) !== String(evento.id || '') &&
        String(outro.instalador || '').trim().toLowerCase() === evento.instalador.toLowerCase() &&
        String(outro.data || '').slice(0, 10) === evento.data &&
        evento.horaInicio < (outro.horaFim || '') && outro.horaInicio < evento.horaFim;
    })[0];
    if (conflito) {
      alerta('Conflito de agenda: ' + evento.instalador + ' já tem compromisso em ' +
        fmtData(conflito.data) + ' das ' + conflito.horaInicio + ' às ' + conflito.horaFim + '.');
      return;
    }
    api('agenda', { op: 'salvar', evento: evento })
      .then(function () {
        alerta('Agendamento salvo.', 'sucesso');
        limparFormAgenda();
        return carregarAgenda();
      })
      .catch(function (e) { erroApi(e, 'Salvar agendamento'); });
  }

  /* ---------------- Clientes ---------------- */
  function carregarClientes() {
    return api('clientes', { op: 'listar' }).then(function (r) {
      estado.clientes = listaDe(r, ['clientes']);
      renderClientes();
    }).catch(function (e) { erroApi(e, 'Clientes'); });
  }
  function renderClientes() {
    if (!estado.clientes.length) {
      $('clientes-lista').innerHTML = '<p class="texto-menor">Nenhum cliente cadastrado.</p>';
      return;
    }
    $('clientes-lista').innerHTML = '<table class="tabela"><thead><tr><th>Nome</th><th>Telefone</th><th>E-mail</th><th>Endereço</th><th>Ações</th></tr></thead><tbody>' +
      estado.clientes.map(function (c) {
        return '<tr><td>' + esc(c.nome || '—') + '</td><td>' + esc(c.telefone || '—') + '</td>' +
          '<td>' + esc(c.email || '—') + '</td><td>' + esc(c.endereco || '—') + '</td>' +
          '<td><div class="linha-acoes">' +
          '<button type="button" class="btn btn-secundario btn-pequeno" data-editar-cliente="' + esc(c.id) + '">Editar</button>' +
          '<button type="button" class="btn btn-perigo btn-pequeno" data-excluir-cliente="' + esc(c.id) + '">Excluir</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table>';
    Array.prototype.forEach.call($('clientes-lista').querySelectorAll('[data-editar-cliente]'), function (b) {
      b.addEventListener('click', function () {
        var c = estado.clientes.filter(function (x) { return String(x.id) === b.getAttribute('data-editar-cliente'); })[0];
        if (!c) return;
        $('cl-id').value = c.id || '';
        $('cl-nome').value = c.nome || '';
        $('cl-telefone').value = c.telefone || '';
        $('cl-email').value = c.email || '';
        $('cl-endereco').value = c.endereco || '';
        $('btn-cliente-cancelar').classList.remove('oculto');
      });
    });
    Array.prototype.forEach.call($('clientes-lista').querySelectorAll('[data-excluir-cliente]'), function (b) {
      b.addEventListener('click', function () {
        if (!window.confirm('Excluir este cliente?')) return;
        api('clientes', { op: 'excluir', id: b.getAttribute('data-excluir-cliente') })
          .then(function () { alerta('Cliente excluído.', 'sucesso'); return carregarClientes(); })
          .catch(function (e) { erroApi(e, 'Excluir cliente'); });
      });
    });
  }
  function limparFormCliente() {
    ['cl-id', 'cl-nome', 'cl-telefone', 'cl-email', 'cl-endereco'].forEach(function (id) { $(id).value = ''; });
    $('btn-cliente-cancelar').classList.add('oculto');
  }

  /* ---------------- Produtos e preços ---------------- */
  function acharChave(obj, aliases, canonica) {
    for (var i = 0; i < aliases.length; i++) {
      if (obj && obj[aliases[i]] !== undefined) return aliases[i];
    }
    return canonica;
  }
  // Lê um valor numérico de um mapa (número direto ou objeto com campo de preço)
  function valorMapa(mapa, chave) {
    if (!mapa) return 0;
    if (Array.isArray(mapa)) {
      var item = mapa.filter(function (x) {
        return String(x.nome || x.tipo || x.cor || x.acabamento || x.id) === String(chave);
      })[0];
      return item ? num(item.preco != null ? item.preco : (item.valor != null ? item.valor : item.multiplicador)) : 0;
    }
    var v = mapa[chave];
    if (v && typeof v === 'object') return num(v.preco != null ? v.preco : (v.valor != null ? v.valor : v.multiplicador));
    return num(v);
  }
  function gravarMapa(precos, chaveMapa, chave, valor) {
    var mapa = precos[chaveMapa];
    if (Array.isArray(mapa)) {
      var item = mapa.filter(function (x) {
        return String(x.nome || x.tipo || x.cor || x.acabamento || x.id) === String(chave);
      })[0];
      if (!item) { item = { nome: chave }; mapa.push(item); }
      if (item.multiplicador !== undefined && item.preco === undefined && item.valor === undefined) item.multiplicador = valor;
      else if (item.valor !== undefined && item.preco === undefined) item.valor = valor;
      else item.preco = valor;
      return;
    }
    if (!mapa || typeof mapa !== 'object') { mapa = {}; precos[chaveMapa] = mapa; }
    if (mapa[chave] && typeof mapa[chave] === 'object') {
      if (mapa[chave].multiplicador !== undefined && mapa[chave].preco === undefined) mapa[chave].multiplicador = valor;
      else mapa[chave].preco = valor;
    } else {
      mapa[chave] = valor;
    }
  }

  function renderProdutos() {
    var precos = estado.precos || {};
    var chaveM2 = acharChave(precos, ['precoM2', 'precosM2', 'tabelaM2', 'm2', 'preco_m2'], 'precoM2');
    var chaveCores = acharChave(precos, ['corMult', 'multiplicadoresCor', 'multiplicadorCor', 'cores', 'multiplicadoresCores'], 'multiplicadoresCor');
    var chaveAcab = acharChave(precos, ['acabamentoMetro', 'acabamentosMetro', 'acabamentos', 'precoAcabamento'], 'acabamentoMetro');
    var escalares = [
      { rotulo: 'Área mínima cobrada (m²)', aliases: ['areaMinima', 'areaMinimaM2', 'area_minima'], canonica: 'areaMinima' },
      { rotulo: 'Preço por furo (R$)', aliases: ['precoFuro', 'furo', 'precoPorFuro'], canonica: 'precoFuro' },
      { rotulo: 'Instalação — valor base (R$)', aliases: ['instalacaoBase', 'instalacao_base'], canonica: 'instalacaoBase' },
      { rotulo: 'Instalação — por m² (R$/m²)', aliases: ['instalacaoM2', 'instalacaoPorM2', 'instalacao_m2'], canonica: 'instalacaoM2' }
    ];

    var tipos = (VD.TIPOS || []).map(opcaoValor);
    var espessuras = (VD.ESPESSURAS || []).map(opcaoValor);
    var tabelaM2 = precos[chaveM2];
    function precoCelula(tipo, esp) {
      if (Array.isArray(tabelaM2)) {
        var item = tabelaM2.filter(function (x) {
          return String(x.tipo) === String(tipo) && String(x.espessura) === String(esp);
        })[0];
        return item ? num(item.preco != null ? item.preco : item.valor) : 0;
      }
      var linha = (tabelaM2 && tabelaM2[tipo]) || {};
      var v = linha[esp];
      if (v && typeof v === 'object') return num(v.preco != null ? v.preco : v.valor);
      return num(v);
    }

    $('produtos-conteudo').innerHTML =
      '<div class="form-grid">' + escalares.map(function (campo) {
        var chave = acharChave(precos, campo.aliases, campo.canonica);
        return '<label>' + esc(campo.rotulo) +
          '<input type="number" min="0" step="any" data-escalar="' + esc(chave) + '" value="' + esc(num(precos[chave])) + '"></label>';
      }).join('') + '</div>' +

      '<h3>Tabela de preço do m² — tipo × espessura (R$/m²)</h3>' +
      '<div class="tabela-rolavel"><table class="tabela"><thead><tr><th>Tipo</th>' +
      espessuras.map(function (e) { return '<th>' + esc(e) + ' mm</th>'; }).join('') + '</tr></thead><tbody>' +
      tipos.map(function (tipo) {
        return '<tr><td>' + esc(tipo) + '</td>' + espessuras.map(function (esp) {
          return '<td><input type="number" min="0" step="any" style="width:7rem" data-m2-tipo="' + esc(tipo) +
            '" data-m2-esp="' + esc(esp) + '" value="' + esc(precoCelula(tipo, esp)) + '"></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +

      '<h3>Multiplicadores de cor</h3><div class="form-grid">' +
      (VD.CORES || []).map(function (cor) {
        var nome = opcaoValor(cor);
        return '<label>' + esc(opcaoRotulo(cor)) +
          '<input type="number" min="0" step="any" data-cor="' + esc(nome) + '" value="' +
          esc(valorMapa(precos[chaveCores], nome) || 1) + '"></label>';
      }).join('') + '</div>' +

      '<h3>Acabamento (R$ por metro)</h3><div class="form-grid">' +
      (VD.ACABAMENTOS || []).map(function (acab) {
        var nome = opcaoValor(acab);
        return '<label>' + esc(opcaoRotulo(acab)) +
          '<input type="number" min="0" step="any" data-acabamento="' + esc(nome) + '" value="' +
          esc(valorMapa(precos[chaveAcab], nome)) + '"></label>';
      }).join('') + '</div>' +

      '<h3>Perfis e ferragens codificadas (catálogo da loja)</h3>' +
      '<div class="tabela-rolavel"><table class="tabela"><thead><tr><th>Código</th><th>Descrição</th><th>Cor</th><th>Unid.</th><th>Preço (R$)</th></tr></thead><tbody>' +
      (estado.catalogoCodificado || VD.CATALOGO_FERRAGENS || []).map(function (f) {
        return '<tr><td>' + esc(f.codigo) + '</td><td>' + esc(f.descricao) + '</td><td>' + esc(f.cor || '') +
          '</td><td>' + esc(f.unidade || 'UN') + '</td>' +
          '<td><input type="number" min="0" step="any" style="width:7rem" data-cod-preco="' + esc(f.codigo) + '" value="' + esc(num(f.preco)) + '"></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<h3>Ferragens (preços)</h3><div id="ferragens-editor"></div>' +
      '<button type="button" class="btn btn-secundario btn-pequeno" id="btn-add-ferragem">+ Adicionar ferragem</button>' +
      '<div class="acoes"><button type="button" class="btn btn-primario" id="btn-salvar-precos">Salvar preços</button></div>';

    var ferragensEdit = JSON.parse(JSON.stringify(estado.ferragens || []));
    function renderFerragens() {
      $('ferragens-editor').innerHTML = ferragensEdit.length
        ? '<div class="tabela-rolavel"><table class="tabela"><thead><tr><th>Nome</th><th>Preço (R$)</th><th></th></tr></thead><tbody>' +
          ferragensEdit.map(function (f, i) {
            return '<tr><td><input data-fer-nome="' + i + '" value="' + esc(f.nome || '') + '"></td>' +
              '<td><input type="number" min="0" step="any" data-fer-preco="' + i + '" value="' + esc(num(f.preco)) + '"></td>' +
              '<td><button type="button" class="btn btn-perigo btn-pequeno" data-fer-remover="' + i + '">Remover</button></td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<p class="texto-menor">Nenhuma ferragem cadastrada.</p>';
      Array.prototype.forEach.call($('ferragens-editor').querySelectorAll('[data-fer-remover]'), function (b) {
        b.addEventListener('click', function () {
          sincronizarFerragens();
          ferragensEdit.splice(Number(b.getAttribute('data-fer-remover')), 1);
          renderFerragens();
        });
      });
    }
    function sincronizarFerragens() {
      Array.prototype.forEach.call($('ferragens-editor').querySelectorAll('[data-fer-nome]'), function (inp) {
        ferragensEdit[Number(inp.getAttribute('data-fer-nome'))].nome = inp.value.trim();
      });
      Array.prototype.forEach.call($('ferragens-editor').querySelectorAll('[data-fer-preco]'), function (inp) {
        ferragensEdit[Number(inp.getAttribute('data-fer-preco'))].preco = num(inp.value);
      });
    }
    renderFerragens();
    $('btn-add-ferragem').addEventListener('click', function () {
      sincronizarFerragens();
      ferragensEdit.push({ id: 'fer-' + Date.now(), nome: '', preco: 0 });
      renderFerragens();
    });
    $('btn-salvar-precos').addEventListener('click', function () {
      sincronizarFerragens();
      var novosPrecos = JSON.parse(JSON.stringify(estado.precos || {}));
      Array.prototype.forEach.call($('produtos-conteudo').querySelectorAll('[data-escalar]'), function (inp) {
        novosPrecos[inp.getAttribute('data-escalar')] = num(inp.value);
      });
      Array.prototype.forEach.call($('produtos-conteudo').querySelectorAll('[data-m2-tipo]'), function (inp) {
        var tipo = inp.getAttribute('data-m2-tipo'), esp = inp.getAttribute('data-m2-esp');
        if (Array.isArray(novosPrecos[chaveM2])) {
          var item = novosPrecos[chaveM2].filter(function (x) {
            return String(x.tipo) === tipo && String(x.espessura) === esp;
          })[0];
          if (!item) { item = { tipo: tipo, espessura: isNaN(Number(esp)) ? esp : Number(esp) }; novosPrecos[chaveM2].push(item); }
          item.preco = num(inp.value);
        } else {
          if (!novosPrecos[chaveM2] || typeof novosPrecos[chaveM2] !== 'object') novosPrecos[chaveM2] = {};
          if (!novosPrecos[chaveM2][tipo]) novosPrecos[chaveM2][tipo] = {};
          novosPrecos[chaveM2][tipo][esp] = num(inp.value);
        }
      });
      Array.prototype.forEach.call($('produtos-conteudo').querySelectorAll('[data-cor]'), function (inp) {
        gravarMapa(novosPrecos, chaveCores, inp.getAttribute('data-cor'), num(inp.value));
      });
      Array.prototype.forEach.call($('produtos-conteudo').querySelectorAll('[data-acabamento]'), function (inp) {
        gravarMapa(novosPrecos, chaveAcab, inp.getAttribute('data-acabamento'), num(inp.value));
      });
      api('produtosPrecos', { op: 'salvarPrecos', precos: novosPrecos, ferragens: ferragensEdit,
        catalogoCodificado: (estado.catalogoCodificado || VD.CATALOGO_FERRAGENS || []).map(function (f) {
          var inp = $('produtos-conteudo').querySelector('[data-cod-preco="' + f.codigo + '"]');
          var copia = {}; Object.keys(f).forEach(function (k) { copia[k] = f[k]; });
          if (inp) copia.preco = num(inp.value);
          return copia;
        }) })
        .then(function () {
          alerta('Preços salvos.', 'sucesso');
          return api('catalogo').then(function (r) {
            estado.precos = (r && r.precos) || novosPrecos;
            estado.ferragens = listaDe(r, ['ferragens']);
        estado.catalogoCodificado = (r && r.catalogoCodificado) || VD.CATALOGO_FERRAGENS || [];
            renderProdutos();
          });
        })
        .catch(function (e) { erroApi(e, 'Salvar preços'); });
    });
  }

  /* ---------------- Estoque ---------------- */
  function carregarEstoque() {
    return api('estoque', { op: 'listar' }).then(function (r) {
      estado.estoque = listaDe(r, ['estoque', 'itens']);
      renderEstoque();
    }).catch(function (e) { erroApi(e, 'Estoque'); });
  }
  function renderEstoque() {
    if (!estado.estoque.length) {
      $('estoque-lista').innerHTML = '<p class="texto-menor">Nenhum item em estoque.</p>';
      return;
    }
    $('estoque-lista').innerHTML = '<table class="tabela"><thead><tr><th>Tipo</th><th>Nome</th><th>Quantidade</th><th>Mínimo</th><th>Unidade</th><th>Situação</th><th>Ações</th></tr></thead><tbody>' +
      estado.estoque.map(function (item) {
        var abaixo = num(item.quantidade) < num(item.minimo);
        return '<tr><td>' + esc(item.tipo === 'ferragem' ? 'Ferragem' : 'Chapa') + '</td>' +
          '<td>' + esc(item.nome || '—') + (item.obs ? '<br><span class="texto-menor">' + esc(item.obs) + '</span>' : '') + '</td>' +
          '<td>' + esc(item.quantidade != null ? item.quantidade : 0) + '</td>' +
          '<td>' + esc(item.minimo != null ? item.minimo : 0) + '</td>' +
          '<td>' + esc(item.unidade || 'un') + '</td>' +
          '<td>' + (abaixo
            ? '<span class="badge st-cancelado">Abaixo do mínimo</span>'
            : '<span class="badge st-aprovado">OK</span>') + '</td>' +
          '<td><div class="linha-acoes">' +
          '<button type="button" class="btn btn-secundario btn-pequeno" data-editar-estoque="' + esc(item.id) + '">Editar</button>' +
          '<button type="button" class="btn btn-perigo btn-pequeno" data-excluir-estoque="' + esc(item.id) + '">Excluir</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table>';
    Array.prototype.forEach.call($('estoque-lista').querySelectorAll('[data-editar-estoque]'), function (b) {
      b.addEventListener('click', function () {
        var item = estado.estoque.filter(function (x) { return String(x.id) === b.getAttribute('data-editar-estoque'); })[0];
        if (!item) return;
        $('es-id').value = item.id || '';
        $('es-tipo').value = item.tipo || 'chapa';
        $('es-nome').value = item.nome || '';
        $('es-quantidade').value = item.quantidade != null ? item.quantidade : 0;
        $('es-minimo').value = item.minimo != null ? item.minimo : 0;
        $('es-unidade').value = item.unidade || '';
        $('es-obs').value = item.obs || '';
        $('btn-estoque-cancelar').classList.remove('oculto');
      });
    });
    Array.prototype.forEach.call($('estoque-lista').querySelectorAll('[data-excluir-estoque]'), function (b) {
      b.addEventListener('click', function () {
        if (!window.confirm('Excluir este item do estoque?')) return;
        api('estoque', { op: 'excluir', id: b.getAttribute('data-excluir-estoque') })
          .then(function () { alerta('Item excluído.', 'sucesso'); return carregarEstoque(); })
          .catch(function (e) { erroApi(e, 'Excluir item'); });
      });
    });
  }
  function limparFormEstoque() {
    ['es-id', 'es-nome', 'es-unidade', 'es-obs'].forEach(function (id) { $(id).value = ''; });
    $('es-quantidade').value = 0;
    $('es-minimo').value = 0;
    $('btn-estoque-cancelar').classList.add('oculto');
  }

  /* ---------------- Financeiro ---------------- */
  function resumoFinanceiro() {
    var hoje = hojeISO();
    var mesAtual = hoje.slice(0, 7);
    var aReceber = 0, vencido = 0, recebidoMes = 0;
    estado.pedidos.forEach(function (p) {
      if (p.status === 'Cancelado') return;
      var fin = p.financeiro || {};
      (fin.parcelas || []).forEach(function (parcela) {
        if (parcela.pagoEm) {
          if (String(parcela.pagoEm).slice(0, 7) === mesAtual) recebidoMes += num(parcela.valor);
        } else {
          aReceber += num(parcela.valor);
          if (parcela.vencimento && String(parcela.vencimento).slice(0, 10) < hoje) vencido += num(parcela.valor);
        }
      });
    });
    return { aReceber: aReceber, vencido: vencido, recebidoMes: recebidoMes };
  }
  function renderFinanceiro() {
    var resumo = resumoFinanceiro();
    $('financeiro-resumo').innerHTML =
      '<div class="metrica-card"><div class="texto-menor">A receber</div><div class="valor" style="font-size:1.3rem;font-weight:700">' + esc(fmtBRL(resumo.aReceber)) + '</div></div>' +
      '<div class="metrica-card"><div class="texto-menor">Vencido</div><div class="valor atrasado" style="font-size:1.3rem;font-weight:700">' + esc(fmtBRL(resumo.vencido)) + '</div></div>' +
      '<div class="metrica-card"><div class="texto-menor">Recebido no mês</div><div class="valor" style="font-size:1.3rem;font-weight:700">' + esc(fmtBRL(resumo.recebidoMes)) + '</div></div>';
    var selecionado = $('fin-pedido').value;
    $('fin-pedido').innerHTML = '<option value="">Selecione um pedido…</option>' +
      estado.pedidos.map(function (p) {
        return '<option value="' + esc(p.numero) + '"' + (String(p.numero) === String(selecionado) ? ' selected' : '') + '>' +
          'Pedido ' + esc(p.numero) + ' — ' + esc((p.cliente || {}).nome || '') + ' (' + esc(fmtBRL(p.total)) + ')</option>';
      }).join('');
    if (estado.financeiroNumero != null && String(estado.financeiroNumero) === String($('fin-pedido').value)) {
      renderFinanceiroPedido();
    }
  }
  function selecionarPedidoFinanceiro(numero) {
    estado.financeiroNumero = numero || null;
    estado.financeiro = null;
    if (!numero) { $('financeiro-conteudo').innerHTML = ''; return; }
    var pedido = pedidoPorNumero(numero);
    $('financeiro-conteudo').innerHTML = '<p class="texto-menor">Carregando financeiro…</p>';
    api('financeiro', { op: 'obter', numero: isNaN(Number(numero)) ? numero : Number(numero) })
      .then(function (r) {
        var fin = (r && r.financeiro) || r || {};
        estado.financeiro = {
          entrada: num(fin.entrada),
          formaPagamento: fin.formaPagamento || '',
          parcelas: JSON.parse(JSON.stringify(fin.parcelas || []))
        };
        renderFinanceiroPedido();
      })
      .catch(function () {
        // Sem financeiro salvo ainda: parte do que estiver no pedido
        var fin = (pedido && pedido.financeiro) || {};
        estado.financeiro = {
          entrada: num(fin.entrada),
          formaPagamento: fin.formaPagamento || '',
          parcelas: JSON.parse(JSON.stringify(fin.parcelas || []))
        };
        renderFinanceiroPedido();
      });
  }
  function renderFinanceiroPedido() {
    var pedido = pedidoPorNumero(estado.financeiroNumero);
    var fin = estado.financeiro;
    if (!pedido || !fin) { $('financeiro-conteudo').innerHTML = ''; return; }
    var hoje = hojeISO();
    var recebidoParcelas = fin.parcelas.filter(function (x) { return x.pagoEm; })
      .reduce(function (s, x) { return s + num(x.valor); }, 0);
    var totalRecebido = num(fin.entrada) + recebidoParcelas;
    var saldo = num(pedido.total) - totalRecebido;

    $('financeiro-conteudo').innerHTML =
      '<h3>Pedido ' + esc(pedido.numero) + ' — ' + esc((pedido.cliente || {}).nome || '') + '</h3>' +
      '<p>Total do pedido: <span class="valor">' + esc(fmtBRL(pedido.total)) + '</span> · ' +
      'Total recebido: <span class="valor">' + esc(fmtBRL(totalRecebido)) + '</span> · ' +
      '<strong>Saldo a receber: <span class="valor">' + esc(fmtBRL(saldo)) + '</span></strong></p>' +
      '<div class="form-grid">' +
      '<label>Entrada (R$) <input id="fin-entrada" type="number" min="0" step="any" value="' + esc(fin.entrada) + '"></label>' +
      '<label>Forma de pagamento <input id="fin-forma" value="' + esc(fin.formaPagamento) + '" placeholder="Pix, cartão, boleto…"></label>' +
      '</div>' +
      '<h4>Gerar parcelas</h4><div class="form-grid">' +
      '<label>Quantidade <input id="fin-qtd" type="number" min="1" step="1" value="3"></label>' +
      '<label>Primeiro vencimento <input id="fin-primeiro" type="date" value="' + somarDias(hoje, 30) + '"></label>' +
      '<label>Intervalo (dias) <input id="fin-intervalo" type="number" min="1" step="1" value="30"></label>' +
      '</div><button type="button" class="btn btn-secundario btn-pequeno" id="btn-gerar-parcelas">Gerar parcelas</button>' +
      '<div class="tabela-rolavel"><table class="tabela"><thead><tr><th>#</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th>Forma</th><th>Ação</th></tr></thead><tbody>' +
      (fin.parcelas.length ? fin.parcelas.map(function (parcela, i) {
        var vencida = !parcela.pagoEm && parcela.vencimento && String(parcela.vencimento).slice(0, 10) < hoje;
        return '<tr><td>' + esc(parcela.numero != null ? parcela.numero : i + 1) + '</td>' +
          '<td class="valor">' + esc(fmtBRL(parcela.valor)) + '</td>' +
          '<td class="' + (vencida ? 'atrasado' : '') + '">' + esc(fmtData(parcela.vencimento)) + '</td>' +
          '<td>' + (parcela.pagoEm
            ? '<span class="badge st-aprovado">Paga em ' + esc(fmtData(parcela.pagoEm)) + '</span>'
            : (vencida ? '<span class="badge st-cancelado">Vencida</span>' : '<span class="badge st-novo">Aberta</span>')) + '</td>' +
          '<td>' + esc(parcela.forma || '—') + '</td>' +
          '<td><button type="button" class="btn btn-secundario btn-pequeno" data-parcela="' + i + '">' +
            (parcela.pagoEm ? 'Desfazer pagamento' : 'Marcar como paga') + '</button></td></tr>';
      }).join('') : '<tr><td colspan="6" class="texto-menor">Nenhuma parcela. Gere as parcelas acima.</td></tr>') +
      '</tbody></table></div>' +
      '<div class="acoes"><button type="button" class="btn btn-primario" id="btn-salvar-financeiro">Salvar financeiro</button></div>';

    function sincronizarCampos() {
      fin.entrada = num($('fin-entrada').value);
      fin.formaPagamento = $('fin-forma').value.trim();
    }
    $('btn-gerar-parcelas').addEventListener('click', function () {
      sincronizarCampos();
      var qtd = Math.max(1, Math.floor(num($('fin-qtd').value)));
      var primeiro = $('fin-primeiro').value || somarDias(hoje, 30);
      var intervalo = Math.max(1, Math.floor(num($('fin-intervalo').value)));
      var restante = Math.max(0, num(pedido.total) - num(fin.entrada));
      var valorBase = Math.floor((restante / qtd) * 100) / 100;
      fin.parcelas = [];
      for (var i = 0; i < qtd; i++) {
        var valor = i === qtd - 1
          ? Math.round((restante - valorBase * (qtd - 1)) * 100) / 100
          : valorBase;
        fin.parcelas.push({
          numero: i + 1, valor: valor,
          vencimento: somarDias(primeiro, intervalo * i),
          pagoEm: null, forma: fin.formaPagamento || ''
        });
      }
      renderFinanceiroPedido();
    });
    Array.prototype.forEach.call($('financeiro-conteudo').querySelectorAll('[data-parcela]'), function (b) {
      b.addEventListener('click', function () {
        sincronizarCampos();
        var parcela = fin.parcelas[Number(b.getAttribute('data-parcela'))];
        if (parcela.pagoEm) { parcela.pagoEm = null; }
        else { parcela.pagoEm = hojeISO(); parcela.forma = fin.formaPagamento || parcela.forma || ''; }
        renderFinanceiroPedido();
      });
    });
    $('btn-salvar-financeiro').addEventListener('click', function () {
      sincronizarCampos();
      api('financeiro', {
        op: 'salvar',
        numero: isNaN(Number(pedido.numero)) ? pedido.numero : Number(pedido.numero),
        financeiro: fin
      }).then(function () {
        alerta('Financeiro do pedido ' + pedido.numero + ' salvo.', 'sucesso');
        pedido.financeiro = JSON.parse(JSON.stringify(fin));
        return carregarPedidos().then(renderFinanceiro);
      }).catch(function (e) { erroApi(e, 'Salvar financeiro'); });
    });
  }

  /* ---------------- Usuários (administrador) ---------------- */
  function carregarUsuarios() {
    return api('usuarios', { op: 'listar' }).then(function (r) {
      estado.usuarios = listaDe(r, ['usuarios']);
      renderUsuarios();
    }).catch(function (e) { erroApi(e, 'Usuários'); });
  }
  function renderUsuarios() {
    if (!estado.usuarios.length) {
      $('usuarios-lista').innerHTML = '<p class="texto-menor">Nenhum usuário encontrado.</p>';
      return;
    }
    $('usuarios-lista').innerHTML = '<table class="tabela"><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Ações</th></tr></thead><tbody>' +
      estado.usuarios.map(function (u) {
        return '<tr><td>' + esc(u.nome || '—') + '</td><td>' + esc(u.email || '—') + '</td><td>' + esc(u.perfil || '—') + '</td>' +
          '<td><div class="linha-acoes">' +
          '<button type="button" class="btn btn-secundario btn-pequeno" data-editar-usuario="' + esc(u.email) + '">Editar</button>' +
          '<button type="button" class="btn btn-perigo btn-pequeno" data-excluir-usuario="' + esc(u.email) + '">Excluir</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table>';
    Array.prototype.forEach.call($('usuarios-lista').querySelectorAll('[data-editar-usuario]'), function (b) {
      b.addEventListener('click', function () {
        var u = estado.usuarios.filter(function (x) { return x.email === b.getAttribute('data-editar-usuario'); })[0];
        if (!u) return;
        $('us-nome').value = u.nome || '';
        $('us-email').value = u.email || '';
        $('us-perfil').value = u.perfil || 'vendedor';
        $('us-senha').value = '';
        $('btn-usuario-cancelar').classList.remove('oculto');
      });
    });
    Array.prototype.forEach.call($('usuarios-lista').querySelectorAll('[data-excluir-usuario]'), function (b) {
      b.addEventListener('click', function () {
        var email = b.getAttribute('data-excluir-usuario');
        if (!window.confirm('Excluir o usuário ' + email + '?')) return;
        api('usuarios', { op: 'excluir', email: email })
          .then(function () { alerta('Usuário excluído.', 'sucesso'); return carregarUsuarios(); })
          .catch(function (e) { erroApi(e, 'Excluir usuário'); });
      });
    });
  }
  function limparFormUsuario() {
    ['us-nome', 'us-email', 'us-senha'].forEach(function (id) { $(id).value = ''; });
    $('us-perfil').value = 'vendedor';
    $('btn-usuario-cancelar').classList.add('oculto');
  }

  /* ---------------- Ligações de eventos e início ---------------- */
  function iniciar() {
    if (CFG.LOJA_NOME) {
      $('loja-nome').textContent = CFG.LOJA_NOME;
      document.title = 'Painel administrativo — ' + CFG.LOJA_NOME;
    }

    $('form-login').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var botao = $('btn-login');
      botao.disabled = true;
      api('login', { email: $('login-email').value.trim(), senha: $('login-senha').value })
        .then(function (r) {
          var usuario = (r && r.usuario) || {};
          guardarSessao(r && r.token, usuario);
          entrar(usuario);
        })
        .catch(function (e) { erroApi(e, 'Entrar'); })
        .then(function () { botao.disabled = false; });
    });
    $('btn-sair').addEventListener('click', function () {
      api('logout').catch(function () { /* sai mesmo se a API falhar */ }).then(function () {
        if (VD.sessao && VD.sessao.limpar) VD.sessao.limpar();
        estado.pedidos = []; estado.carregado = {};
        mostrarLogin();
      });
    });
    $('btn-demo-reset').addEventListener('click', function () {
      if (typeof VD.demoReset !== 'function') return;
      if (!window.confirm('Restaurar os dados demo? As alterações locais serão perdidas.')) return;
      Promise.resolve().then(function () { return VD.demoReset(); })
        .then(function () {
          alerta('Dados demo restaurados.', 'sucesso');
          estado.financeiro = null; estado.financeiroNumero = null;
          return carregarBase();
        })
        .then(function () { abrirAba(estado.abaAtual); })
        .catch(function (e) { erroApi(e, 'Restaurar dados demo'); });
    });

    // Pedidos
    ['f-busca', 'f-inicio', 'f-fim', 'f-status', 'f-produto', 'f-vendedor'].forEach(function (id) {
      $(id).addEventListener('input', renderPedidos);
      $(id).addEventListener('change', renderPedidos);
    });
    $('btn-limpar-filtros').addEventListener('click', function () {
      ['f-busca', 'f-inicio', 'f-fim', 'f-status', 'f-produto', 'f-vendedor']
        .forEach(function (id) { $(id).value = ''; });
      renderPedidos();
    });
    $('btn-visao').addEventListener('click', function () {
      estado.visao = estado.visao === 'kanban' ? 'lista' : 'kanban';
      renderPedidos();
    });
    $('btn-novo-pedido').addEventListener('click', abrirNovoPedido);

    // Agenda
    $('form-agenda').addEventListener('submit', salvarAgenda);
    $('btn-agenda-cancelar').addEventListener('click', limparFormAgenda);

    // Clientes
    $('form-cliente').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var cliente = {
        id: $('cl-id').value || undefined,
        nome: $('cl-nome').value.trim(),
        telefone: $('cl-telefone').value.trim(),
        email: $('cl-email').value.trim(),
        endereco: $('cl-endereco').value.trim()
      };
      api('clientes', { op: 'salvar', cliente: cliente })
        .then(function () { alerta('Cliente salvo.', 'sucesso'); limparFormCliente(); return carregarClientes(); })
        .catch(function (e) { erroApi(e, 'Salvar cliente'); });
    });
    $('btn-cliente-cancelar').addEventListener('click', limparFormCliente);

    // Estoque
    $('form-estoque').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var item = {
        id: $('es-id').value || undefined,
        tipo: $('es-tipo').value,
        nome: $('es-nome').value.trim(),
        quantidade: num($('es-quantidade').value),
        minimo: num($('es-minimo').value),
        unidade: $('es-unidade').value.trim() || 'un',
        obs: $('es-obs').value.trim()
      };
      api('estoque', { op: 'salvar', item: item })
        .then(function () { alerta('Item de estoque salvo.', 'sucesso'); limparFormEstoque(); return carregarEstoque(); })
        .catch(function (e) { erroApi(e, 'Salvar estoque'); });
    });
    $('btn-estoque-cancelar').addEventListener('click', limparFormEstoque);

    // Financeiro
    $('fin-pedido').addEventListener('change', function () {
      selecionarPedidoFinanceiro($('fin-pedido').value);
    });

    // Usuários
    $('form-usuario').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var usuario = {
        nome: $('us-nome').value.trim(),
        email: $('us-email').value.trim(),
        perfil: $('us-perfil').value
      };
      var senha = $('us-senha').value;
      if (senha) usuario.senha = senha;
      api('usuarios', { op: 'salvar', usuario: usuario })
        .then(function () { alerta('Usuário salvo.', 'sucesso'); limparFormUsuario(); return carregarUsuarios(); })
        .catch(function (e) { erroApi(e, 'Salvar usuário'); });
    });
    $('btn-usuario-cancelar').addEventListener('click', limparFormUsuario);

    var usuario = sessaoAtual();
    if (usuario) entrar(usuario);
    else mostrarLogin();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
