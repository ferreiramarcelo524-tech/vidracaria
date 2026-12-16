/* ============================================================
   Vidraçaria — Camada de API (VD.api)
   ------------------------------------------------------------
   Carregar DEPOIS de config.js e comum.js.

   VD.api(acao, dados) -> Promise que resolve com o campo `dados`
   da resposta, ou rejeita com Error(mensagem em português).

   DOIS MODOS, mesma interface e mesmas regras:
   1) SERVIDOR: se VD_CONFIG.API_URL estiver preenchida (URL do
      Apps Script), faz POST com Content-Type text/plain (evita o
      preflight de CORS) e corpo JSON {acao, token, dados}.
      A resposta esperada é JSON {ok, dados, erro}.
   2) DEMO LOCAL: se API_URL estiver vazia, tudo roda no navegador
      e fica no localStorage (chave 'vd_demo_db_v1'), com dados de
      exemplo criados na primeira vez. VD.demoReset() apaga o banco
      demo (o próximo acesso recria o seed).

   AÇÕES:
     login {email, senha}              -> {token, usuario}
     logout                            -> {ok}
     catalogo                          -> {precos, ferragens}   (público)
     criarPedido {cliente, itens, descontoPct?, vendedor?}
                                       -> {numero, total, pedido}
                                          (público: desconto 0, status Novo)
     acompanharPedido {numero, telefone} -> pedido sem custos (público)
     listarPedidos                     -> {pedidos}
     atualizarPedido {numero, mudancas} -> {pedido}
     clientes {op:'listar'|'salvar'|'excluir', cliente?, id?}
     produtosPrecos {op:'listar'|'salvarPrecos', precos?, ferragens?}
     estoque {op:'listar'|'salvar'|'excluir', item?, id?}
     financeiro {op:'obter'|'salvar', numero, financeiro?}
     agenda {op:'listar'|'salvar'|'excluir', evento?, id?}
     metricas {inicio, fim}            -> {atual, anterior, graficos}
     usuarios {op:'listar'|'salvar'|'excluir', usuario?, email?}
                                          (só administrador; nunca
                                           retorna senha/hash)

   PERCENTUAIS nas métricas (conversao, margemBruta, retrabalho,
   inadimplencia) vão de 0 a 100 (ex.: 42.5 = 42,5%).
   ============================================================ */
(function () {
  'use strict';

  var VD = window.VD = window.VD || {};
  var CHAVE_DB = 'vd_demo_db_v1';

  function config() { return window.VD_CONFIG || {}; }
  VD.modoDemo = function () { return !config().API_URL; };

  /* ---------------- Utilidades internas ---------------- */

  function clone(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }
  function erro(mensagem) { throw new Error(mensagem); }
  function texto(v) { return String(v == null ? '' : v).trim(); }
  function numero(v, padrao) {
    var n = Number(v);
    return isNaN(n) ? padrao : n;
  }
  function dataDe(iso) { // 'AAAA-MM-DD' a partir de ISO ou data simples
    return iso ? String(iso).slice(0, 10) : '';
  }
  function normalizarTelefone(s) {
    var d = VD.soDigitos(s);
    if (d.length >= 12 && d.indexOf('55') === 0) d = d.slice(2);
    return d;
  }
  function agoraISO() { return new Date().toISOString(); }
  function dois(n) { return (n < 10 ? '0' : '') + n; }

  // Data/hora ISO de n dias atrás (para o seed), em horário comercial.
  function diasAtrasISO(n, hora) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(hora == null ? 10 : hora, 0, 0, 0);
    return d.toISOString();
  }
  function dataRelativa(n) { // n dias a partir de hoje -> 'AAAA-MM-DD'
    return VD.addDias(VD.hojeISO(), n);
  }

  // Remove custos (e margem) de qualquer estrutura, recursivamente.
  var CHAVES_CUSTO = { custo: 1, custoTotal: 1, custoUnitario: 1,
                      margemBruta: 1, margemBrutaValor: 1 };
  function semCustos(obj) {
    if (Array.isArray(obj)) return obj.map(semCustos);
    if (obj && typeof obj === 'object') {
      var saida = {};
      Object.keys(obj).forEach(function (chave) {
        if (!CHAVES_CUSTO[chave]) saida[chave] = semCustos(obj[chave]);
      });
      return saida;
    }
    return obj;
  }
  function perfilSemCusto(perfil) {
    return perfil === 'producao' || perfil === 'instalador';
  }
  function pedidoParaPerfil(pedido, perfil) {
    var copia = clone(pedido);
    return perfilSemCusto(perfil) ? semCustos(copia) : copia;
  }

  /* ---------------- Banco demo (localStorage) ---------------- */

  var memoriaFallback = null; // se o localStorage estiver indisponível

  function carregarDB() {
    var bruto = null;
    try { bruto = localStorage.getItem(CHAVE_DB); } catch (e) { bruto = null; }
    if (!bruto && memoriaFallback) bruto = memoriaFallback;
    if (bruto) {
      try {
        var db = JSON.parse(bruto);
        if (db && db.versao === 3 && Array.isArray(db.pedidos)) return db;
      } catch (e) { /* banco corrompido: recria o seed abaixo */ }
    }
    var novo = criarSeed();
    salvarDB(novo);
    return novo;
  }

  function salvarDB(db) {
    var bruto = JSON.stringify(db);
    memoriaFallback = bruto;
    try { localStorage.setItem(CHAVE_DB, bruto); } catch (e) { /* segue em memória */ }
  }

  // Apaga o banco demo local (botão no admin). Não afeta o servidor.
  VD.demoReset = function () {
    memoriaFallback = null;
    try { localStorage.removeItem(CHAVE_DB); } catch (e) { /* idem */ }
    if (VD.sessao) VD.sessao.limpar();
    return true;
  };

  /* ---------------- Seed de demonstração ---------------- */
  // ATENÇÃO: as senhas dos usuários demo ficam em texto puro APENAS
  // neste banco local de demonstração, para facilitar o teste.
  // No servidor (Apps Script) a senha é guardada como hash, nunca
  // em texto puro, e nunca é devolvida nas respostas.

  function financeiroSeed(total, entradaPct, parcelasSpec, entradaVencDias) {
    // parcelasSpec: [{vencEmDias, pago}] — o restante após a entrada
    // é dividido igualmente entre as parcelas.
    var entradaValor = VD.arred(total * entradaPct / 100);
    var restante = VD.arred(total - entradaValor);
    var parcelas = [];
    if (parcelasSpec.length) {
      var base = VD.arred(restante / parcelasSpec.length);
      var acumulado = 0;
      parcelasSpec.forEach(function (spec, i) {
        var valor = (i === parcelasSpec.length - 1)
          ? VD.arred(restante - acumulado) : base;
        acumulado = VD.arred(acumulado + valor);
        parcelas.push({
          valor: valor,
          vencimento: dataRelativa(spec.vencEmDias),
          pago: !!spec.pago,
          pagoEm: spec.pago ? dataRelativa(Math.min(spec.vencEmDias, -1)) : null
        });
      });
    }
    return {
      formaPagamento: parcelas.length ? 'Entrada + parcelas' : 'À vista',
      formaCondicao: parcelas.length ? 'Entrada + parcelas' : 'À vista',
      // Entrada é valor numérico (considerada recebida na aprovação).
      entrada: entradaPct > 0 ? entradaValor : 0,
      parcelas: parcelas
    };
  }

  function criarSeed() {
    var precos = clone(VD.PRECOS_PADRAO);
    var ferragens = clone(VD.FERRAGENS_PADRAO);
    ferragens.codificadas = clone(VD.CATALOGO_FERRAGENS);

    var usuarios = [
      { nome: 'Administrador', email: 'admin@vidracaria.local',
        senha: 'admin123', perfil: 'administrador', ativo: true },
      { nome: 'Vendedor Demo', email: 'vendedor@vidracaria.local',
        senha: 'venda123', perfil: 'vendedor', ativo: true },
      { nome: 'Produção Demo', email: 'producao@vidracaria.local',
        senha: 'prod123', perfil: 'producao', ativo: true },
      { nome: 'Instalador Demo', email: 'instalador@vidracaria.local',
        senha: 'inst123', perfil: 'instalador', ativo: true }
    ];

    var clientes = [
      { id: 'cli-1', nome: 'Maria Clara Souza', telefone: '(11) 98765-1001',
        email: 'maria.clara@exemplo.com', endereco: 'Rua das Flores, 120 - Centro' },
      { id: 'cli-2', nome: 'João Pedro Almeida', telefone: '(11) 98765-1002',
        email: 'joao.pedro@exemplo.com', endereco: 'Av. Paulista, 1500 - Bela Vista' },
      { id: 'cli-3', nome: 'Ana Beatriz Lima', telefone: '(11) 98765-1003',
        email: 'ana.beatriz@exemplo.com', endereco: 'Rua do Comércio, 45 - Moema' },
      { id: 'cli-4', nome: 'Carlos Eduardo Santos', telefone: '(11) 98765-1004',
        email: 'carlos.eduardo@exemplo.com', endereco: 'Rua Vergueiro, 890 - Vila Mariana' },
      { id: 'cli-5', nome: 'Fernanda Oliveira', telefone: '(11) 98765-1005',
        email: 'fernanda.oliveira@exemplo.com', endereco: 'Alameda Santos, 300 - Cerqueira César' },
      { id: 'cli-6', nome: 'Roberto Ferreira', telefone: '(11) 98765-1006',
        email: 'roberto.ferreira@exemplo.com', endereco: 'Rua Augusta, 720 - Consolação' },
      { id: 'cli-7', nome: 'Juliana Costa', telefone: '(11) 98765-1007',
        email: 'juliana.costa@exemplo.com', endereco: 'Rua Oscar Freire, 210 - Jardins' },
      { id: 'cli-8', nome: 'Marcos Vinícius Rocha', telefone: '(11) 98765-1008',
        email: 'marcos.rocha@exemplo.com', endereco: 'Av. Faria Lima, 2000 - Itaim Bibi' }
    ].map(function (c, i) {
      c.codigo = String(100 + i); c.cpfCnpj = ''; c.rgIe = '';
      c.bairro = ''; c.cidade = 'Marabá'; c.cep = ''; c.rota = ''; c.uf = 'PA'; c.celular = c.telefone;
      c.observacoes = '';
      c.criadoEm = diasAtrasISO(55 - i * 5, 9);
      c.atualizadoEm = c.criadoEm;
      return c;
    });

    // Pedidos de exemplo: datas relativas a hoje, itens calculados
    // pela mesma fórmula do orçamento (VD.calcularPedido).
    var specs = [
      { cliente: 0, status: 'Novo', criadoDias: 0, prazoDias: 12, descontoPct: 0,
        vendedor: '', observacoes: 'Pedido pelo simulador do site.',
        itens: [{ produto: 'box', tipo: 'temperado', espessura: 8, cor: 'incolor',
                  acabamento: 'lapidado', largura: 1200, altura: 1900, quantidade: 1,
                  furos: 0, ferragemId: 'kit-box-correr', instalacao: true }] },
      { cliente: 1, status: 'Orçado', criadoDias: 3, prazoDias: 15, descontoPct: 5,
        vendedor: 'Vendedor Demo', observacoes: 'Cliente pediu prazo para decidir.',
        itens: [{ produto: 'janela', tipo: 'temperado', espessura: 6, cor: 'verde',
                  acabamento: 'lapidado', largura: 1500, altura: 1200, quantidade: 2,
                  furos: 0, ferragemId: 'kit-janela-correr', instalacao: true }] },
      { cliente: 2, status: 'Orçado', criadoDias: 9, prazoDias: 14, descontoPct: 0,
        vendedor: 'Vendedor Demo', observacoes: '',
        itens: [
          { produto: 'espelho', tipo: 'comum', espessura: 4, cor: 'incolor',
            acabamento: 'bisote', largura: 1800, altura: 900, quantidade: 1,
            furos: 4, ferragemId: 'botoes-espelho', instalacao: true },
          { produto: 'vidro', tipo: 'comum', espessura: 6, cor: 'fume',
            acabamento: 'lapidado', largura: 800, altura: 600, quantidade: 1,
            furos: 0, ferragemId: 'botoes-fixacao', instalacao: false }] },
      { cliente: 3, status: 'Aprovado', criadoDias: 6, aprovadoDias: 4, prazoDias: 10,
        descontoPct: 8, vendedor: 'Vendedor Demo', observacoes: 'Medir novamente antes de cortar.',
        itens: [{ produto: 'porta', tipo: 'temperado', espessura: 10, cor: 'incolor',
                  acabamento: 'lapidado', largura: 900, altura: 2100, quantidade: 1,
                  furos: 2, ferragemId: 'kit-porta-pivotante', instalacao: true }],
        financeiro: { entradaPct: 50, entradaVencDias: -4, parcelas: [{ vencEmDias: 20, pago: false }] } },
      { cliente: 4, status: 'Em produção', criadoDias: 18, aprovadoDias: 16, prazoDias: -3,
        descontoPct: 0, vendedor: 'Administrador', observacoes: 'ATRASADO: aguardando ferragem.',
        retrabalhoItens: 0, itensProduzidos: 1,
        itens: [
          { produto: 'box', tipo: 'temperado', espessura: 8, cor: 'bronze',
            acabamento: 'lapidado', largura: 1400, altura: 2000, quantidade: 1,
            furos: 0, ferragemId: 'kit-box-abrir', instalacao: true },
          { produto: 'janela', tipo: 'temperado', espessura: 6, cor: 'incolor',
            acabamento: 'lapidado', largura: 1000, altura: 1000, quantidade: 1,
            furos: 0, ferragemId: 'kit-janela-maximar', instalacao: true }],
        financeiro: { entradaPct: 40, entradaVencDias: -16, parcelas: [
          { vencEmDias: -5, pago: false }, { vencEmDias: 25, pago: false }] } },
      { cliente: 5, status: 'Pronto', criadoDias: 25, aprovadoDias: 23, prazoDias: 2,
        descontoPct: 5, vendedor: 'Vendedor Demo', observacoes: 'Uma peça refeita (risco no corte).',
        retrabalhoItens: 1, itensProduzidos: 2,
        itens: [{ produto: 'espelho', tipo: 'comum', espessura: 6, cor: 'incolor',
                  acabamento: 'bisote', largura: 2000, altura: 1100, quantidade: 2,
                  furos: 0, ferragemId: 'moldura-aluminio', instalacao: true }],
        financeiro: { entradaPct: 50, entradaVencDias: -23, parcelas: [
          { vencEmDias: -10, pago: true }, { vencEmDias: 18, pago: false }] } },
      { cliente: 6, status: 'Em instalação', criadoDias: 32, aprovadoDias: 30, prazoDias: 1,
        descontoPct: 10, vendedor: 'Vendedor Demo', observacoes: 'Instalação agendada.',
        retrabalhoItens: 0, itensProduzidos: 3,
        itens: [
          { produto: 'porta', tipo: 'temperado', espessura: 8, cor: 'fume',
            acabamento: 'lapidado', largura: 1000, altura: 2100, quantidade: 1,
            furos: 0, ferragemId: 'kit-porta-correr', instalacao: true },
          { produto: 'janela', tipo: 'laminado', espessura: 8, cor: 'incolor',
            acabamento: 'lapidado', largura: 2000, altura: 1500, quantidade: 2,
            furos: 0, ferragemId: 'kit-janela-correr', instalacao: true }],
        financeiro: { entradaPct: 50, entradaVencDias: -30, parcelas: [
          { vencEmDias: -15, pago: true }, { vencEmDias: 12, pago: false }] } },
      { cliente: 7, status: 'Entregue', criadoDias: 30, aprovadoDias: 28, entregueDias: 5,
        prazoDias: -3, descontoPct: 0, vendedor: 'Administrador', observacoes: '',
        retrabalhoItens: 0, itensProduzidos: 1,
        itens: [{ produto: 'box', tipo: 'temperado', espessura: 8, cor: 'incolor',
                  acabamento: 'lapidado', largura: 1100, altura: 1900, quantidade: 1,
                  furos: 0, ferragemId: 'kit-box-correr', instalacao: true }],
        financeiro: { entradaPct: 50, entradaVencDias: -28, parcelas: [{ vencEmDias: -8, pago: true }] } },
      { cliente: 1, status: 'Entregue', criadoDias: 50, aprovadoDias: 47, entregueDias: 20,
        prazoDias: -18, descontoPct: 10, vendedor: 'Vendedor Demo', observacoes: '',
        retrabalhoItens: 1, itensProduzidos: 4,
        itens: [
          { produto: 'janela', tipo: 'comum', espessura: 6, cor: 'verde',
            acabamento: 'lapidado', largura: 1800, altura: 1400, quantidade: 3,
            furos: 0, ferragemId: 'kit-janela-correr', instalacao: true },
          { produto: 'espelho', tipo: 'comum', espessura: 4, cor: 'incolor',
            acabamento: 'lapidado', largura: 900, altura: 1200, quantidade: 1,
            furos: 4, ferragemId: 'botoes-espelho', instalacao: false }],
        financeiro: { entradaPct: 30, entradaVencDias: -47, parcelas: [
          { vencEmDias: -40, pago: true }, { vencEmDias: -10, pago: true }] } },
      { cliente: 2, status: 'Cancelado', criadoDias: 14, canceladoDias: 10, prazoDias: 7,
        descontoPct: 0, vendedor: 'Vendedor Demo', observacoes: '',
        motivoCancelamento: 'Cliente desistiu do projeto',
        itens: [{ produto: 'vidro', tipo: 'laminado', espessura: 10, cor: 'bronze',
                  acabamento: 'bisote', largura: 2400, altura: 1200, quantidade: 1,
                  furos: 6, ferragemId: 'botoes-fixacao', instalacao: true }] }
    ];

    var pedidos = specs.map(function (spec, indice) {
      var cliente = clientes[spec.cliente];
      var calculo = VD.calcularPedido(spec.itens, spec.descontoPct, precos, ferragens);
      var criadoEm = diasAtrasISO(spec.criadoDias, 9 + (indice % 8));
      var ano = criadoEm.slice(0, 4);
      var numeroPedido = 'VD-' + ano + '-' + ('0000' + (indice + 1)).slice(-4);
      var historico = [{
        data: criadoEm, usuario: spec.vendedor || 'Cliente (site)',
        acao: 'Pedido criado', statusAnterior: null, statusNovo: 'Novo'
      }];
      if (spec.aprovadoDias != null) {
        historico.push({ data: diasAtrasISO(spec.aprovadoDias, 11),
          usuario: spec.vendedor || 'Vendedor Demo', acao: 'Pedido aprovado',
          statusAnterior: 'Orçado', statusNovo: 'Aprovado' });
      }
      if (spec.status !== 'Novo' && spec.status !== 'Aprovado') {
        historico.push({
          data: diasAtrasISO(spec.entregueDias != null ? spec.entregueDias
            : spec.canceladoDias != null ? spec.canceladoDias
            : Math.max(spec.criadoDias - 2, 0), 15),
          usuario: spec.status === 'Cancelado' ? (spec.vendedor || 'Vendedor Demo')
            : spec.status === 'Entregue' || spec.status === 'Em instalação'
              ? 'Instalador Demo' : 'Produção Demo',
          acao: spec.status === 'Cancelado'
            ? 'Pedido cancelado: ' + spec.motivoCancelamento
            : 'Status alterado para ' + spec.status,
          statusAnterior: null, statusNovo: spec.status
        });
      }
      return {
        numero: numeroPedido,
        clienteId: cliente.id,
        cliente: clone(cliente),
        projeto: { referencia: 'Y-DEMO' + (indice + 1), projetista: 'Projetista Demo',
                   modelo: '', numeroCliente: cliente.codigo,
                   impressoDesteLado: false, impressoOposto: false },
        itens: calculo.itensCalculados,
        subtotal: calculo.subtotal,
        descontoPct: spec.descontoPct,
        descontoValor: calculo.descontoValor,
        total: calculo.total,
        custoTotal: calculo.custoTotal,
        m2Total: calculo.m2Total,
        status: spec.status,
        vendedor: spec.vendedor || '',
        observacoes: spec.observacoes || '',
        criadoEm: criadoEm,
        atualizadoEm: historico[historico.length - 1].data,
        aprovadoEm: spec.aprovadoDias != null ? diasAtrasISO(spec.aprovadoDias, 11) : null,
        entregueEm: spec.entregueDias != null ? diasAtrasISO(spec.entregueDias, 16) : null,
        canceladoEm: spec.canceladoDias != null ? diasAtrasISO(spec.canceladoDias, 15) : null,
        prazoEntrega: dataRelativa(spec.prazoDias),
        motivoCancelamento: spec.motivoCancelamento || '',
        retrabalhoItens: spec.retrabalhoItens || 0,
        itensProduzidos: spec.itensProduzidos || 0,
        financeiro: spec.financeiro
          ? financeiroSeed(calculo.total, spec.financeiro.entradaPct, spec.financeiro.parcelas, spec.financeiro.entradaVencDias)
          : { formaPagamento: '', entrada: 0, parcelas: [] },
        historico: historico
      };
    });

    var agenda = [
      { id: 'age-1', titulo: 'Instalação — ' + pedidos[6].numero, tipo: 'instalacao',
        pedidoNumero: pedidos[6].numero, clienteNome: pedidos[6].cliente.nome,
        data: dataRelativa(0), horaInicio: '14:00', horaFim: '17:00',
        responsavel: 'Instalador Demo', endereco: pedidos[6].cliente.endereco,
        observacoes: 'Porta de correr e janelas.', criadoEm: diasAtrasISO(3, 10) },
      { id: 'age-2', titulo: 'Instalação — ' + pedidos[5].numero, tipo: 'instalacao',
        pedidoNumero: pedidos[5].numero, clienteNome: pedidos[5].cliente.nome,
        data: dataRelativa(2), horaInicio: '09:00', horaFim: '11:00',
        responsavel: 'Instalador Demo', endereco: pedidos[5].cliente.endereco,
        observacoes: 'Espelhos com moldura.', criadoEm: diasAtrasISO(2, 10) },
      { id: 'age-3', titulo: 'Medição final — ' + pedidos[3].numero, tipo: 'medicao',
        pedidoNumero: pedidos[3].numero, clienteNome: pedidos[3].cliente.nome,
        data: dataRelativa(4), horaInicio: '10:00', horaFim: '11:00',
        responsavel: 'Instalador Demo', endereco: pedidos[3].cliente.endereco,
        observacoes: 'Confirmar medida da porta pivotante.', criadoEm: diasAtrasISO(1, 10) }
    ];

    var estoque = [
      { id: 'est-1', nome: 'Chapa vidro temperado 8mm incolor 3000×2000', categoria: 'Chapas',
        unidade: 'chapa', quantidade: 6, estoqueMinimo: 3 },
      { id: 'est-2', nome: 'Chapa vidro comum 6mm incolor 3000×2000', categoria: 'Chapas',
        unidade: 'chapa', quantidade: 9, estoqueMinimo: 4 },
      { id: 'est-3', nome: 'Chapa espelho 4mm 3000×2000', categoria: 'Chapas',
        unidade: 'chapa', quantidade: 2, estoqueMinimo: 3 },
      { id: 'est-4', nome: 'Chapa vidro laminado 8mm incolor', categoria: 'Chapas',
        unidade: 'chapa', quantidade: 4, estoqueMinimo: 2 },
      { id: 'est-5', nome: 'Kit box de correr', categoria: 'Ferragens',
        unidade: 'kit', quantidade: 12, estoqueMinimo: 5 },
      { id: 'est-6', nome: 'Kit porta pivotante', categoria: 'Ferragens',
        unidade: 'kit', quantidade: 5, estoqueMinimo: 3 },
      { id: 'est-7', nome: 'Puxador inox 400mm', categoria: 'Ferragens',
        unidade: 'un', quantidade: 18, estoqueMinimo: 6 },
      { id: 'est-8', nome: 'Botões de fixação (par)', categoria: 'Ferragens',
        unidade: 'par', quantidade: 40, estoqueMinimo: 15 },
      { id: 'est-9', nome: 'Silicone neutro transparente', categoria: 'Insumos',
        unidade: 'tubo', quantidade: 24, estoqueMinimo: 10 }
    ].map(function (item) {
      item.observacoes = '';
      item.atualizadoEm = diasAtrasISO(1, 8);
      return item;
    });

    return {
      versao: 3,
      sequenciaPedido: pedidos.length,
      usuarios: usuarios,
      sessoes: {}, // token -> email (só demo)
      precos: precos,
      ferragens: ferragens,
      clientes: clientes,
      pedidos: pedidos,
      estoque: estoque,
      agenda: agenda
    };
  }

  /* ---------------- Autenticação e permissões (demo) ---------------- */

  function usuarioPublico(u) {
    return { nome: u.nome, email: u.email, perfil: u.perfil, ativo: u.ativo !== false };
  }
  function acharUsuario(db, email) {
    email = texto(email).toLowerCase();
    for (var i = 0; i < db.usuarios.length; i++) {
      if (db.usuarios[i].email.toLowerCase() === email) return db.usuarios[i];
    }
    return null;
  }
  // Usuário da sessão atual, ou null se não houver token válido.
  function usuarioDaSessao(db) {
    var sessao = VD.sessao ? VD.sessao.get() : null;
    if (!sessao || !sessao.token) return null;
    var email = db.sessoes[sessao.token];
    if (!email) return null;
    var usuario = acharUsuario(db, email);
    return (usuario && usuario.ativo !== false) ? usuario : null;
  }
  function exigirLogin(db) {
    var usuario = usuarioDaSessao(db);
    if (!usuario) erro('Sessão expirada. Faça login novamente.');
    return usuario;
  }
  function exigirPerfil(usuario, perfis) {
    if (perfis.indexOf(usuario.perfil) === -1) {
      erro('Você não tem permissão para esta ação.');
    }
  }
  function validarDesconto(usuario, descontoPct) {
    var pct = numero(descontoPct, 0);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      erro('Desconto inválido: informe entre 0% e 100%.');
    }
    var maximo = VD.DESCONTO_MAX[usuario.perfil];
    if (maximo != null && pct > maximo) {
      erro('Desconto acima do permitido para o seu perfil (máximo ' + maximo + '%).');
    }
    return pct;
  }

  /* ---------------- Validações de cadastro ---------------- */

  function validarCliente(cliente) {
    if (!cliente || !texto(cliente.nome)) erro('Informe o nome do cliente.');
    if (normalizarTelefone(cliente.telefone).length < 10) {
      erro('Informe um telefone válido do cliente (com DDD).');
    }
    return {
      nome: texto(cliente.nome),
      telefone: texto(cliente.telefone),
      email: texto(cliente.email),
      endereco: texto(cliente.endereco),
      codigo: texto(cliente.codigo), cpfCnpj: texto(cliente.cpfCnpj),
      rgIe: texto(cliente.rgIe), bairro: texto(cliente.bairro),
      cidade: texto(cliente.cidade), cep: texto(cliente.cep),
      rota: texto(cliente.rota), uf: texto(cliente.uf),
      celular: texto(cliente.celular),
      observacoes: texto(cliente.observacoes)
    };
  }

  function validarPrecos(precos) {
    if (!precos || typeof precos !== 'object') erro('Preços inválidos.');
    var saida = clone(precos);
    saida.areaMinimaM2 = numero(precos.areaMinimaM2, NaN);
    if (isNaN(saida.areaMinimaM2) || saida.areaMinimaM2 < 0) {
      erro('Área mínima inválida.');
    }
    Object.keys(VD.TIPOS).forEach(function (tipo) {
      if (!precos.m2 || !precos.m2[tipo]) erro('Faltam preços do vidro ' + tipo + '.');
      VD.ESPESSURAS.forEach(function (esp) {
        var v = numero(precos.m2[tipo][esp], NaN);
        if (isNaN(v) || v < 0) erro('Preço inválido: ' + tipo + ' ' + esp + 'mm.');
        saida.m2[tipo][esp] = v;
      });
    });
    Object.keys(VD.CORES).forEach(function (cor) {
      var v = precos.corMult ? numero(precos.corMult[cor], NaN) : NaN;
      if (isNaN(v) || v <= 0) erro('Multiplicador de cor inválido: ' + cor + '.');
      saida.corMult[cor] = v;
    });
    Object.keys(VD.ACABAMENTOS).forEach(function (acab) {
      var v = precos.acabamentoMetro ? numero(precos.acabamentoMetro[acab], NaN) : NaN;
      if (isNaN(v) || v < 0) erro('Preço de acabamento inválido: ' + acab + '.');
      saida.acabamentoMetro[acab] = v;
    });
    ['precoFuro', 'instalacaoBase', 'instalacaoM2'].forEach(function (campo) {
      var v = numero(precos[campo], NaN);
      if (isNaN(v) || v < 0) erro('Preço inválido: ' + campo + '.');
      saida[campo] = v;
    });
    return saida;
  }

  function validarFerragens(ferragens) {
    if (!ferragens || typeof ferragens !== 'object') erro('Ferragens inválidas.');
    var saida = {};
    Object.keys(VD.PRODUTOS).forEach(function (produto) {
      var lista = ferragens[produto];
      if (!Array.isArray(lista)) erro('Faltam as ferragens de ' + produto + '.');
      saida[produto] = lista.map(function (f) {
        if (!f || !texto(f.id) || !texto(f.nome)) {
          erro('Ferragem sem id ou nome em ' + produto + '.');
        }
        var preco = numero(f.preco, NaN);
        if (isNaN(preco) || preco < 0) erro('Preço de ferragem inválido: ' + f.nome + '.');
        return { id: texto(f.id), nome: texto(f.nome), preco: VD.arred(preco) };
      });
    });
    if (Array.isArray(ferragens.codificadas)) {
      saida.codificadas = ferragens.codificadas.map(function (f) {
        if (!f || !texto(f.codigo)) erro('Ferragem codificada sem código.');
        var preco = numero(f.preco, NaN);
        if (isNaN(preco) || preco < 0) erro('Preço inválido: ' + f.codigo + '.');
        return { codigo: texto(f.codigo), descricao: texto(f.descricao),
          categoria: texto(f.categoria), cor: texto(f.cor),
          unidade: texto(f.unidade) || 'UN', preco: VD.arred(preco),
          codigoDesenho: texto(f.codigoDesenho) };
      });
    } else {
      saida.codificadas = clone(VD.CATALOGO_FERRAGENS);
    }
    return saida;
  }

  function validarFinanceiro(financeiro) {
    if (!financeiro || typeof financeiro !== 'object') {
      return { formaPagamento: '', entrada: 0, parcelas: [] };
    }
    function parcela(p, rotulo) {
      if (!p) return null;
      var valor = numero(p.valor, NaN);
      if (isNaN(valor) || valor < 0) erro('Valor inválido em ' + rotulo + '.');
      if (valor > 0 && !/^\d{4}-\d{2}-\d{2}$/.test(texto(p.vencimento))) {
        erro('Informe o vencimento de ' + rotulo + '.');
      }
      return {
        valor: VD.arred(valor),
        vencimento: texto(p.vencimento) || null,
        pago: !!p.pago,
        pagoEm: p.pago ? (texto(p.pagoEm) || VD.hojeISO()) : null
      };
    }
    var parcelas = Array.isArray(financeiro.parcelas) ? financeiro.parcelas : [];
    return {
      formaPagamento: texto(financeiro.formaPagamento),
      formaCondicao: texto(financeiro.formaCondicao || financeiro.formaPagamento),
      entrada: VD.arred(Math.max(0, numero(
        financeiro.entrada && typeof financeiro.entrada === 'object'
          ? financeiro.entrada.valor : financeiro.entrada, 0))),
      parcelas: parcelas.map(function (p, i) {
        return parcela(p, 'parcela ' + (i + 1));
      }).filter(function (p) { return p && p.valor > 0; })
    };
  }

  function cobrancas(pedido) { // entrada + parcelas, numa lista só
    var lista = [];
    var fin = pedido.financeiro || {};
    var entradaValor = fin.entrada && typeof fin.entrada === 'object'
      ? numero(fin.entrada.valor, 0) : numero(fin.entrada, 0);
    if (entradaValor > 0) {
      lista.push({ valor: entradaValor, vencimento: null, pago: true,
        pagoEm: (pedido.aprovadoEm || pedido.criadoEm || '').slice(0, 10) || null });
    }
    (fin.parcelas || []).forEach(function (p) { lista.push(p); });
    return lista;
  }

  function acharPedido(db, numeroPedido) {
    numeroPedido = texto(numeroPedido).toUpperCase();
    for (var i = 0; i < db.pedidos.length; i++) {
      if (db.pedidos[i].numero.toUpperCase() === numeroPedido) return db.pedidos[i];
    }
    return null;
  }

  function registrarHistorico(pedido, usuarioNome, acao, statusAnterior, statusNovo) {
    pedido.historico = pedido.historico || [];
    pedido.historico.push({
      em: agoraISO(),
      data: agoraISO(),
      detalhe: statusNovo && statusNovo !== statusAnterior
        ? 'Status: ' + (statusAnterior || '—') + ' → ' + statusNovo : '',
      usuario: usuarioNome || 'Sistema',
      acao: acao,
      statusAnterior: statusAnterior || null,
      statusNovo: statusNovo || null
    });
    pedido.atualizadoEm = agoraISO();
  }

  // Aplica datas/motivo conforme o novo status. Lança erro se
  // cancelar sem motivo.
  function aplicarStatus(pedido, novoStatus, motivo) {
    var anterior = pedido.status;
    if (novoStatus === 'Cancelado') {
      var motivoFinal = texto(motivo) || texto(pedido.motivoCancelamento);
      if (!motivoFinal) erro('Informe o motivo do cancelamento.');
      pedido.motivoCancelamento = motivoFinal;
      if (!pedido.canceladoEm) pedido.canceladoEm = agoraISO();
    } else if (anterior === 'Cancelado') {
      pedido.motivoCancelamento = '';
      pedido.canceladoEm = null;
    }
    if (novoStatus === 'Aprovado' && !pedido.aprovadoEm) {
      pedido.aprovadoEm = agoraISO();
    }
    if (['Em produção', 'Pronto', 'Em instalação', 'Entregue'].indexOf(novoStatus) !== -1 &&
        !pedido.aprovadoEm) {
      pedido.aprovadoEm = agoraISO();
    }
    if ((novoStatus === 'Novo' || novoStatus === 'Orçado') && anterior !== novoStatus) {
      pedido.aprovadoEm = null; // voltou para orçamento
    }
    if (novoStatus === 'Entregue' && !pedido.entregueEm) {
      pedido.entregueEm = agoraISO();
    }
    if (novoStatus !== 'Entregue' && anterior === 'Entregue') {
      pedido.entregueEm = null;
    }
    pedido.status = novoStatus;
    return anterior;
  }

  function recalcular(pedido, db, descontoPct) {
    var calculo = VD.calcularPedido(pedido.itens, descontoPct, db.precos, db.ferragens);
    pedido.itens = calculo.itensCalculados;
    pedido.subtotal = calculo.subtotal;
    pedido.descontoPct = numero(descontoPct, 0);
    pedido.descontoValor = calculo.descontoValor;
    pedido.total = calculo.total;
    pedido.custoTotal = calculo.custoTotal;
    pedido.m2Total = calculo.m2Total;
  }

  /* ---------------- Ações de pedidos (demo) ---------------- */

  function acaoCriarPedido(db, dados) {
    var usuario = usuarioDaSessao(db); // pode ser público (sem login)
    if (usuario && perfilSemCusto(usuario.perfil)) {
      erro('Você não tem permissão para criar pedidos.');
    }
    var cliente = validarCliente(dados.cliente);
    if (!Array.isArray(dados.itens) || !dados.itens.length) {
      erro('Informe pelo menos um item no pedido.');
    }
    // Público: desconto sempre 0 e status Novo. Logado: respeita o
    // desconto máximo do perfil.
    var descontoPct = usuario ? validarDesconto(usuario, dados.descontoPct) : 0;
    var status = 'Novo';
    if (usuario && dados.status) {
      if (VD.STATUS.indexOf(dados.status) === -1) erro('Status inválido: ' + dados.status);
      status = dados.status;
    }

    db.sequenciaPedido += 1;
    var numeroPedido = 'VD-' + new Date().getFullYear() + '-' +
      ('0000' + db.sequenciaPedido).slice(-4);

    // Reaproveita/cadastra o cliente pelo telefone.
    var telefoneNorm = normalizarTelefone(cliente.telefone);
    var clienteCadastrado = null;
    db.clientes.forEach(function (c) {
      if (!clienteCadastrado && normalizarTelefone(c.telefone) === telefoneNorm) {
        clienteCadastrado = c;
      }
    });
    if (!clienteCadastrado) {
      clienteCadastrado = {
        id: VD.uid(), nome: cliente.nome, telefone: cliente.telefone,
        email: cliente.email, endereco: cliente.endereco,
        codigo: cliente.codigo, cpfCnpj: cliente.cpfCnpj, rgIe: cliente.rgIe,
        bairro: cliente.bairro, cidade: cliente.cidade, cep: cliente.cep,
        rota: cliente.rota, uf: cliente.uf, celular: cliente.celular,
        observacoes: cliente.observacoes,
        criadoEm: agoraISO(), atualizadoEm: agoraISO()
      };
      db.clientes.push(clienteCadastrado);
    }

    var pedido = {
      numero: numeroPedido,
      clienteId: clienteCadastrado.id,
      cliente: cliente,
      projeto: dados.projeto || (dados.itens[0] && dados.itens[0].projeto) || {},
      itens: dados.itens,
      descontoPct: descontoPct,
      status: 'Novo',
      vendedor: usuario ? (texto(dados.vendedor) || usuario.nome) : texto(dados.vendedor),
      observacoes: texto(dados.observacoes),
      criadoEm: agoraISO(),
      atualizadoEm: agoraISO(),
      aprovadoEm: null, entregueEm: null, canceladoEm: null,
      prazoEntrega: texto(dados.prazoEntrega) || null,
      motivoCancelamento: '',
      retrabalhoItens: 0, itensProduzidos: 0,
      financeiro: usuario && dados.financeiro ? validarFinanceiro(dados.financeiro)
        : { formaPagamento: '', entrada: null, parcelas: [] },
      historico: []
    };
    recalcular(pedido, db, descontoPct); // valida itens e preços atuais
    if (status !== 'Novo') {
      aplicarStatus(pedido, status, dados.motivoCancelamento || dados.motivo);
    }
    registrarHistorico(pedido, usuario ? usuario.nome : 'Cliente (site)',
      usuario ? 'Pedido criado' : 'Pedido criado pelo site', null, pedido.status);
    db.pedidos.push(pedido);
    return {
      numero: pedido.numero,
      total: pedido.total,
      pedido: pedidoParaPerfil(pedido, usuario ? usuario.perfil : 'vendedor')
    };
  }

  function acaoAcompanharPedido(db, dados) {
    var pedido = acharPedido(db, dados.numero);
    // Mesma mensagem para número inexistente ou telefone errado,
    // para não revelar quais números existem.
    if (!pedido ||
        normalizarTelefone(pedido.cliente.telefone) !== normalizarTelefone(dados.telefone)) {
      erro('Pedido não encontrado. Confira o número e o telefone.');
    }
    var copia = semCustos(clone(pedido));
    // Histórico público: sem o nome interno de quem mexeu.
    copia.historico = (copia.historico || []).map(function (h) {
      return { data: h.data, acao: h.acao,
               statusAnterior: h.statusAnterior, statusNovo: h.statusNovo };
    });
    return copia;
  }

  function acaoListarPedidos(db, dados) {
    var usuario = exigirLogin(db);
    var pedidos = db.pedidos.slice().sort(function (a, b) {
      return String(b.criadoEm).localeCompare(String(a.criadoEm));
    });
    if (dados && dados.status) {
      pedidos = pedidos.filter(function (p) { return p.status === dados.status; });
    }
    if (dados && texto(dados.busca)) {
      var busca = texto(dados.busca).toLowerCase();
      var buscaDigitos = VD.soDigitos(dados.busca);
      pedidos = pedidos.filter(function (p) {
        return p.numero.toLowerCase().indexOf(busca) !== -1 ||
          p.cliente.nome.toLowerCase().indexOf(busca) !== -1 ||
          (buscaDigitos && VD.soDigitos(p.cliente.telefone).indexOf(buscaDigitos) !== -1);
      });
    }
    return { pedidos: pedidos.map(function (p) {
      return pedidoParaPerfil(p, usuario.perfil);
    }) };
  }

  function acaoAtualizarPedido(db, dados) {
    var usuario = exigirLogin(db);
    var pedido = acharPedido(db, dados.numero);
    if (!pedido) erro('Pedido não encontrado: ' + texto(dados.numero));
    var mudancas = dados.mudancas || {};
    var chaves = Object.keys(mudancas);
    if (!chaves.length) erro('Nenhuma alteração informada.');

    // Permissões por perfil:
    // - produção: só status Em produção/Pronto e retrabalhoItens
    //   (itensProduzidos acompanha o retrabalho para a métrica);
    // - instalador: só status Em instalação/Entregue;
    // - administrador/vendedor: tudo, com desconto máximo do perfil.
    if (usuario.perfil === 'producao') {
      var permitidasProd = { status: 1, retrabalhoItens: 1, itensProduzidos: 1 };
      chaves.forEach(function (chave) {
        if (!permitidasProd[chave]) erro('Você não tem permissão para alterar ' + chave + '.');
      });
      if (mudancas.status && ['Em produção', 'Pronto'].indexOf(mudancas.status) === -1) {
        erro('Produção só pode mover o pedido para Em produção ou Pronto.');
      }
    } else if (usuario.perfil === 'instalador') {
      chaves.forEach(function (chave) {
        if (chave !== 'status') erro('Você não tem permissão para alterar ' + chave + '.');
      });
      if (['Em instalação', 'Entregue'].indexOf(mudancas.status) === -1) {
        erro('Instalador só pode mover o pedido para Em instalação ou Entregue.');
      }
    }

    var descricoes = [];
    var statusAnterior = pedido.status;

    if (mudancas.cliente != null) {
      var cliente = validarCliente(mudancas.cliente);
      pedido.cliente = cliente;
      descricoes.push('Dados do cliente atualizados');
    }
    if (mudancas.itens != null || mudancas.descontoPct != null) {
      var descontoPct = mudancas.descontoPct != null
        ? validarDesconto(usuario, mudancas.descontoPct)
        : pedido.descontoPct;
      if (mudancas.itens != null) {
        if (!Array.isArray(mudancas.itens) || !mudancas.itens.length) {
          erro('Informe pelo menos um item no pedido.');
        }
        pedido.itens = mudancas.itens;
      }
      recalcular(pedido, db, descontoPct); // preço sempre recalculado aqui
      descricoes.push(mudancas.itens != null ? 'Itens atualizados' : 'Desconto atualizado');
    }
    if (mudancas.projeto != null) { pedido.projeto = mudancas.projeto; descricoes.push('Projeto atualizado'); }
    if (mudancas.vendedor != null) pedido.vendedor = texto(mudancas.vendedor);
    if (mudancas.observacoes != null) pedido.observacoes = texto(mudancas.observacoes);
    if (mudancas.prazoEntrega !== undefined) {
      pedido.prazoEntrega = texto(mudancas.prazoEntrega) || null;
      descricoes.push('Prazo de entrega atualizado');
    }
    if (mudancas.retrabalhoItens != null) {
      var retrabalho = numero(mudancas.retrabalhoItens, NaN);
      if (isNaN(retrabalho) || retrabalho < 0) erro('Retrabalho inválido.');
      pedido.retrabalhoItens = Math.floor(retrabalho);
      descricoes.push('Retrabalho registrado: ' + pedido.retrabalhoItens + ' item(ns)');
    }
    if (mudancas.itensProduzidos != null) {
      var produzidos = numero(mudancas.itensProduzidos, NaN);
      if (isNaN(produzidos) || produzidos < 0) erro('Itens produzidos inválido.');
      pedido.itensProduzidos = Math.floor(produzidos);
    }
    if (mudancas.financeiro != null) {
      pedido.financeiro = validarFinanceiro(mudancas.financeiro);
      descricoes.push('Financeiro atualizado');
    }
    if (mudancas.status != null) {
      if (VD.STATUS.indexOf(mudancas.status) === -1) {
        erro('Status inválido: ' + mudancas.status);
      }
      if (mudancas.status !== pedido.status) {
        aplicarStatus(pedido, mudancas.status,
          mudancas.motivoCancelamento || mudancas.motivo);
        descricoes.push(mudancas.status === 'Cancelado'
          ? 'Pedido cancelado: ' + pedido.motivoCancelamento
          : 'Status alterado para ' + mudancas.status);
        // Ao concluir a produção, conta os itens produzidos se ainda
        // não houver registro (base da métrica de retrabalho).
        if (mudancas.status === 'Pronto' && !pedido.itensProduzidos) {
          pedido.itensProduzidos = pedido.itens.reduce(function (soma, item) {
            return soma + (item.quantidade || 1);
          }, 0);
        }
      } else if (mudancas.status === 'Cancelado' &&
                 (mudancas.motivoCancelamento || mudancas.motivo)) {
        pedido.motivoCancelamento = texto(mudancas.motivoCancelamento || mudancas.motivo);
      }
    } else if (mudancas.motivoCancelamento != null && pedido.status === 'Cancelado') {
      if (!texto(mudancas.motivoCancelamento)) erro('Informe o motivo do cancelamento.');
      pedido.motivoCancelamento = texto(mudancas.motivoCancelamento);
    }

    registrarHistorico(pedido, usuario.nome,
      descricoes.length ? descricoes.join('; ') : 'Pedido atualizado',
      statusAnterior, pedido.status);
    return { pedido: pedidoParaPerfil(pedido, usuario.perfil) };
  }

  /* ---------------- Cadastros (demo) ---------------- */

  function acaoClientes(db, dados) {
    var usuario = exigirLogin(db);
    if (dados.op === 'listar') {
      var clientes = db.clientes.slice().sort(function (a, b) {
        return a.nome.localeCompare(b.nome);
      });
      return { clientes: clone(clientes) };
    }
    if (dados.op === 'salvar') {
      exigirPerfil(usuario, ['administrador', 'vendedor']);
      var dadosCliente = validarCliente(dados.cliente);
      var existente = null;
      if (dados.cliente && dados.cliente.id) {
        db.clientes.forEach(function (c) {
          if (c.id === dados.cliente.id) existente = c;
        });
        if (!existente) erro('Cliente não encontrado.');
      }
      if (existente) {
        Object.keys(dadosCliente).forEach(function (chave) {
          existente[chave] = dadosCliente[chave];
        });
        existente.atualizadoEm = agoraISO();
        return { cliente: clone(existente) };
      }
      var novo = dadosCliente;
      novo.id = VD.uid();
      novo.criadoEm = agoraISO();
      novo.atualizadoEm = agoraISO();
      db.clientes.push(novo);
      return { cliente: clone(novo) };
    }
    if (dados.op === 'excluir') {
      exigirPerfil(usuario, ['administrador']);
      var id = texto(dados.id || (dados.cliente && dados.cliente.id));
      var antes = db.clientes.length;
      db.clientes = db.clientes.filter(function (c) { return c.id !== id; });
      if (db.clientes.length === antes) erro('Cliente não encontrado.');
      return { excluido: true, id: id };
    }
    erro('Operação de clientes inválida: ' + texto(dados.op));
  }

  function acaoProdutosPrecos(db, dados) {
    var usuario = exigirLogin(db);
    if (dados.op === 'listar') {
      return { precos: clone(db.precos), ferragens: clone(db.ferragens) };
    }
    if (dados.op === 'salvarPrecos') {
      exigirPerfil(usuario, ['administrador']);
      if (dados.precos != null) db.precos = validarPrecos(dados.precos);
      if (dados.ferragens != null && !Array.isArray(dados.ferragens)) db.ferragens = validarFerragens(dados.ferragens);
      if (Array.isArray(dados.catalogoCodificado)) {
        var tmp = clone(db.ferragens); tmp.codificadas = dados.catalogoCodificado;
        db.ferragens = validarFerragens(tmp);
      }
      if (dados.precos == null && dados.ferragens == null && !dados.catalogoCodificado) {
        erro('Informe os preços ou as ferragens para salvar.');
      }
      return { precos: clone(db.precos), ferragens: clone(db.ferragens) };
    }
    erro('Operação de produtos/preços inválida: ' + texto(dados.op));
  }

  function acaoEstoque(db, dados) {
    var usuario = exigirLogin(db);
    if (dados.op === 'listar') {
      var itens = db.estoque.slice().sort(function (a, b) {
        return a.nome.localeCompare(b.nome);
      });
      return { estoque: clone(itens), itens: clone(itens) };
    }
    if (dados.op === 'salvar') {
      exigirPerfil(usuario, ['administrador', 'producao']);
      var item = dados.item || {};
      if (!texto(item.nome)) erro('Informe o nome do item de estoque.');
      var quantidade = numero(item.quantidade, NaN);
      if (isNaN(quantidade) || quantidade < 0) erro('Quantidade de estoque inválida.');
      var minimo = numero(item.estoqueMinimo, 0);
      if (isNaN(minimo) || minimo < 0) erro('Estoque mínimo inválido.');
      var limpo = {
        nome: texto(item.nome),
        categoria: texto(item.categoria) || 'Geral',
        unidade: texto(item.unidade) || 'un',
        quantidade: quantidade,
        estoqueMinimo: minimo,
        observacoes: texto(item.observacoes),
        atualizadoEm: agoraISO()
      };
      var existente = null;
      if (item.id) {
        db.estoque.forEach(function (e) { if (e.id === item.id) existente = e; });
        if (!existente) erro('Item de estoque não encontrado.');
      }
      if (existente) {
        Object.keys(limpo).forEach(function (chave) { existente[chave] = limpo[chave]; });
        return { item: clone(existente) };
      }
      limpo.id = VD.uid();
      db.estoque.push(limpo);
      return { item: clone(limpo) };
    }
    if (dados.op === 'excluir') {
      exigirPerfil(usuario, ['administrador', 'producao']);
      var id = texto(dados.id || (dados.item && dados.item.id));
      var antes = db.estoque.length;
      db.estoque = db.estoque.filter(function (e) { return e.id !== id; });
      if (db.estoque.length === antes) erro('Item de estoque não encontrado.');
      return { excluido: true, id: id };
    }
    erro('Operação de estoque inválida: ' + texto(dados.op));
  }

  function acaoFinanceiro(db, dados) {
    var usuario = exigirLogin(db);
    exigirPerfil(usuario, ['administrador', 'vendedor']);
    var pedido = acharPedido(db, dados.numero);
    if (!pedido) erro('Pedido não encontrado: ' + texto(dados.numero));
    if (dados.op === 'salvar') {
      pedido.financeiro = validarFinanceiro(dados.financeiro);
      registrarHistorico(pedido, usuario.nome, 'Financeiro atualizado',
        pedido.status, pedido.status);
    } else if (dados.op !== 'obter') {
      erro('Operação financeira inválida: ' + texto(dados.op));
    }
    var hoje = VD.hojeISO();
    var totalPago = 0, totalVencido = 0;
    cobrancas(pedido).forEach(function (p) {
      if (p.pago) totalPago += p.valor;
      else if (p.vencimento && p.vencimento < hoje) totalVencido += p.valor;
    });
    return {
      numero: pedido.numero,
      financeiro: clone(pedido.financeiro),
      total: pedido.total,
      totalPago: VD.arred(totalPago),
      totalVencido: VD.arred(totalVencido),
      saldo: VD.arred(pedido.total - totalPago)
    };
  }

  function minutos(hora) {
    var m = texto(hora).match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  function acaoAgenda(db, dados) {
    var usuario = exigirLogin(db);
    if (dados.op === 'listar') {
      var eventos = db.agenda.slice().sort(function (a, b) {
        return (a.data + a.horaInicio).localeCompare(b.data + b.horaInicio);
      });
      if (dados.inicio) eventos = eventos.filter(function (e) { return e.data >= dados.inicio; });
      if (dados.fim) eventos = eventos.filter(function (e) { return e.data <= dados.fim; });
      return { eventos: clone(eventos) };
    }
    if (dados.op === 'salvar') {
      exigirPerfil(usuario, ['administrador', 'vendedor', 'instalador']);
      var evento = dados.evento || {};
      if (!/^\d{4}-\d{2}-\d{2}$/.test(texto(evento.data))) {
        erro('Informe a data do evento (AAAA-MM-DD).');
      }
      var horaInicio = texto(evento.horaInicio) || '09:00';
      var inicioMin = minutos(horaInicio);
      if (inicioMin == null) erro('Hora de início inválida (use HH:MM).');
      var horaFim = texto(evento.horaFim);
      if (!horaFim) {
        var fimMinPadrao = inicioMin + 120; // 2 horas por padrão
        horaFim = dois(Math.floor(fimMinPadrao / 60) % 24) + ':' + dois(fimMinPadrao % 60);
      }
      var fimMin = minutos(horaFim);
      if (fimMin == null || fimMin <= inicioMin) {
        erro('Hora de término deve ser depois da hora de início.');
      }
      var pedido = null;
      if (texto(evento.pedidoNumero)) {
        pedido = acharPedido(db, evento.pedidoNumero);
        if (!pedido) erro('Pedido não encontrado: ' + texto(evento.pedidoNumero));
      }
      var limpo = {
        titulo: texto(evento.titulo) ||
          ((texto(evento.tipo) === 'medicao' ? 'Medição' : 'Instalação') +
            (pedido ? ' — ' + pedido.numero : '')),
        tipo: texto(evento.tipo) || 'instalacao',
        pedidoNumero: pedido ? pedido.numero : texto(evento.pedidoNumero),
        clienteNome: texto(evento.clienteNome) || (pedido ? pedido.cliente.nome : ''),
        data: texto(evento.data),
        horaInicio: horaInicio,
        horaFim: horaFim,
        responsavel: texto(evento.responsavel),
        endereco: texto(evento.endereco) || (pedido ? pedido.cliente.endereco : ''),
        observacoes: texto(evento.observacoes)
      };
      // Conflito: mesmo dia, horários sobrepostos e mesmo responsável
      // (sem responsável informado, considera equipe única).
      db.agenda.forEach(function (outro) {
        if (evento.id && outro.id === evento.id) return;
        if (outro.data !== limpo.data) return;
        var sobrepoe = inicioMin < minutos(outro.horaFim) &&
                       minutos(outro.horaInicio) < fimMin;
        if (!sobrepoe) return;
        var mesmoResponsavel = !limpo.responsavel || !outro.responsavel ||
          limpo.responsavel.toLowerCase() === outro.responsavel.toLowerCase();
        if (mesmoResponsavel) {
          erro('Conflito de agenda: já existe "' + outro.titulo + '" em ' +
            VD.fmtData(outro.data) + ' das ' + outro.horaInicio +
            ' às ' + outro.horaFim + '.');
        }
      });
      var existente = null;
      if (evento.id) {
        db.agenda.forEach(function (e) { if (e.id === evento.id) existente = e; });
        if (!existente) erro('Evento não encontrado.');
      }
      if (existente) {
        Object.keys(limpo).forEach(function (chave) { existente[chave] = limpo[chave]; });
        return { evento: clone(existente) };
      }
      limpo.id = VD.uid();
      limpo.criadoEm = agoraISO();
      db.agenda.push(limpo);
      return { evento: clone(limpo) };
    }
    if (dados.op === 'excluir') {
      exigirPerfil(usuario, ['administrador', 'vendedor', 'instalador']);
      var id = texto(dados.id || (dados.evento && dados.evento.id));
      var antes = db.agenda.length;
      db.agenda = db.agenda.filter(function (e) { return e.id !== id; });
      if (db.agenda.length === antes) erro('Evento não encontrado.');
      return { excluido: true, id: id };
    }
    erro('Operação de agenda inválida: ' + texto(dados.op));
  }

  function acaoUsuarios(db, dados) {
    var usuario = exigirLogin(db);
    exigirPerfil(usuario, ['administrador']); // usuários: só administrador
    if (dados.op === 'listar') {
      return { usuarios: db.usuarios.map(usuarioPublico) }; // nunca senha/hash
    }
    if (dados.op === 'salvar') {
      var entrada = dados.usuario || {};
      var email = texto(entrada.email).toLowerCase();
      if (!texto(entrada.nome)) erro('Informe o nome do usuário.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) erro('Informe um e-mail válido.');
      if (!VD.PERFIS[entrada.perfil]) erro('Perfil inválido: ' + texto(entrada.perfil));
      var existente = acharUsuario(db, email);
      if (!existente && texto(entrada.senha).length < 6) {
        erro('Informe uma senha com pelo menos 6 caracteres para o novo usuário.');
      }
      if (existente && existente.email === usuario.email && entrada.ativo === false) {
        erro('Você não pode desativar o seu próprio usuário.');
      }
      if (existente) {
        existente.nome = texto(entrada.nome);
        existente.perfil = entrada.perfil;
        if (entrada.ativo != null) existente.ativo = !!entrada.ativo;
        if (texto(entrada.senha)) {
          if (texto(entrada.senha).length < 6) {
            erro('A senha deve ter pelo menos 6 caracteres.');
          }
          existente.senha = texto(entrada.senha); // demo local; servidor usa hash
        }
        return { usuario: usuarioPublico(existente) };
      }
      var novo = {
        nome: texto(entrada.nome), email: email, senha: texto(entrada.senha),
        perfil: entrada.perfil, ativo: entrada.ativo !== false
      };
      db.usuarios.push(novo);
      return { usuario: usuarioPublico(novo) };
    }
    if (dados.op === 'excluir') {
      var emailExcluir = texto(dados.email ||
        (dados.usuario && dados.usuario.email)).toLowerCase();
      var alvo = acharUsuario(db, emailExcluir);
      if (!alvo) erro('Usuário não encontrado.');
      if (alvo.email === usuario.email) erro('Você não pode excluir o seu próprio usuário.');
      var adminsAtivos = db.usuarios.filter(function (u) {
        return u.perfil === 'administrador' && u.ativo !== false;
      }).length;
      if (alvo.perfil === 'administrador' && adminsAtivos <= 1) {
        erro('Não é possível excluir o último administrador.');
      }
      db.usuarios = db.usuarios.filter(function (u) { return u !== alvo; });
      Object.keys(db.sessoes).forEach(function (token) {
        if (db.sessoes[token] === alvo.email) delete db.sessoes[token];
      });
      return { excluido: true, email: alvo.email };
    }
    erro('Operação de usuários inválida: ' + texto(dados.op));
  }

  /* ---------------- Métricas (demo; mesma estrutura do servidor) ---------------- */

  var STATUS_APROVADOS = ['Aprovado', 'Em produção', 'Pronto',
                          'Em instalação', 'Entregue'];

  function noPeriodo(dataISO, inicio, fim) {
    var d = dataDe(dataISO);
    return !!d && d >= inicio && d <= fim;
  }
  function diasEntre(inicioISO, fimISO) {
    var a = new Date(dataDe(inicioISO) + 'T12:00:00');
    var b = new Date(dataDe(fimISO) + 'T12:00:00');
    return Math.round((b - a) / 86400000);
  }
  function ranking(mapa) {
    return Object.keys(mapa).map(function (nome) {
      var entrada = { nome: nome, valor: VD.arred(mapa[nome].valor), qtd: mapa[nome].qtd };
      return entrada;
    }).sort(function (a, b) { return b.valor - a.valor || b.qtd - a.qtd; });
  }

  function metricasPeriodo(db, inicio, fim, perfil) {
    var hoje = VD.hojeISO();
    var aprovados = db.pedidos.filter(function (p) {
      return STATUS_APROVADOS.indexOf(p.status) !== -1 &&
        noPeriodo(p.aprovadoEm || p.criadoEm, inicio, fim);
    });
    var criados = db.pedidos.filter(function (p) {
      return noPeriodo(p.criadoEm, inicio, fim);
    });
    var convertidos = criados.filter(function (p) { return !!p.aprovadoEm; });
    var entregues = db.pedidos.filter(function (p) {
      return p.status === 'Entregue' && p.aprovadoEm && p.entregueEm &&
        noPeriodo(p.entregueEm, inicio, fim);
    });

    var faturamento = 0, custo = 0, m2 = 0;
    var porProduto = {}, porVendedor = {};
    aprovados.forEach(function (p) {
      faturamento += p.total || 0;
      custo += p.custoTotal || 0;
      m2 += p.m2Total || 0;
      var vendedor = texto(p.vendedor) || 'Sem vendedor';
      if (!porVendedor[vendedor]) porVendedor[vendedor] = { valor: 0, qtd: 0 };
      porVendedor[vendedor].valor += p.total || 0;
      porVendedor[vendedor].qtd += 1;
      (p.itens || []).forEach(function (item) {
        var nome = (VD.PRODUTOS[item.produto] || {}).nome || item.produto;
        if (!porProduto[nome]) porProduto[nome] = { valor: 0, qtd: 0 };
        porProduto[nome].valor += item.total || 0;
        porProduto[nome].qtd += item.quantidade || 1;
      });
    });

    var somaPrazos = 0;
    entregues.forEach(function (p) {
      somaPrazos += diasEntre(p.aprovadoEm, p.entregueEm);
    });

    // Atrasados e inadimplência independem do período.
    var atrasados = db.pedidos.filter(function (p) {
      return p.status !== 'Entregue' && p.status !== 'Cancelado' &&
        p.prazoEntrega && p.prazoEntrega < hoje;
    }).length;
    var vencidoNaoPago = 0, pago = 0;
    db.pedidos.forEach(function (p) {
      if (p.status === 'Cancelado') return;
      cobrancas(p).forEach(function (parcela) {
        if (parcela.pago) pago += parcela.valor;
        else if (parcela.vencimento && parcela.vencimento < hoje) {
          vencidoNaoPago += parcela.valor;
        }
      });
    });

    var retrabalhoItens = 0, itensProduzidos = 0;
    criados.forEach(function (p) {
      retrabalhoItens += p.retrabalhoItens || 0;
      itensProduzidos += p.itensProduzidos || 0;
    });

    var porMotivo = {};
    db.pedidos.forEach(function (p) {
      if (p.status !== 'Cancelado') return;
      if (!noPeriodo(p.canceladoEm || p.criadoEm, inicio, fim)) return;
      var motivo = texto(p.motivoCancelamento) || 'Não informado';
      if (!porMotivo[motivo]) porMotivo[motivo] = { valor: 0, qtd: 0 };
      porMotivo[motivo].qtd += 1;
    });

    var semCusto = perfilSemCusto(perfil);
    return {
      faturamento: VD.arred(faturamento),
      ticketMedio: aprovados.length ? VD.arred(faturamento / aprovados.length) : 0,
      conversao: criados.length
        ? VD.arred(convertidos.length / criados.length * 100) : 0,
      m2Vendidos: Math.round(m2 * 100) / 100,
      // Margem bruta em % do faturamento; null para quem não vê custo.
      margemBruta: semCusto ? null
        : (faturamento > 0 ? VD.arred((faturamento - custo) / faturamento * 100) : 0),
      margemBrutaValor: semCusto ? null : VD.arred(faturamento - custo),
      prazoMedioDias: entregues.length
        ? VD.arred(somaPrazos / entregues.length) : 0,
      atrasados: atrasados,
      retrabalho: itensProduzidos > 0
        ? VD.arred(retrabalhoItens / itensProduzidos * 100) : 0,
      inadimplencia: (vencidoNaoPago + pago) > 0
        ? VD.arred(vencidoNaoPago / (vencidoNaoPago + pago) * 100) : 0,
      pedidosAprovados: aprovados.length,
      orcamentos: criados.length,
      rankingProdutos: ranking(porProduto),
      rankingVendedores: ranking(porVendedor),
      rankingCancelamentos: Object.keys(porMotivo).map(function (motivo) {
        return { motivo: motivo, qtd: porMotivo[motivo].qtd };
      }).sort(function (a, b) { return b.qtd - a.qtd; })
    };
  }

  function acaoMetricas(db, dados) {
    var usuario = exigirLogin(db);
    var hoje = VD.hojeISO();
    var fim = texto(dados.fim) || hoje;
    var inicio = texto(dados.inicio) || (fim.slice(0, 8) + '01');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      erro('Informe o período das métricas (início e fim).');
    }
    if (inicio > fim) erro('A data inicial deve ser antes da data final.');

    // Período anterior: mesma duração, terminando na véspera do início.
    var duracao = diasEntre(inicio, fim);
    var fimAnterior = VD.addDias(inicio, -1);
    var inicioAnterior = VD.addDias(fimAnterior, -duracao);

    // Gráfico mensal: últimos 6 meses até o mês do fim do período.
    var faturamentoMensal = [];
    var cursor = new Date(Number(fim.slice(0, 4)), Number(fim.slice(5, 7)) - 1, 1);
    cursor.setMonth(cursor.getMonth() - 5);
    for (var i = 0; i < 6; i++) {
      var ano = cursor.getFullYear(), mes = cursor.getMonth();
      var prefixo = ano + '-' + dois(mes + 1);
      var valor = 0;
      db.pedidos.forEach(function (p) {
        if (STATUS_APROVADOS.indexOf(p.status) === -1) return;
        if (dataDe(p.aprovadoEm || p.criadoEm).slice(0, 7) === prefixo) {
          valor += p.total || 0;
        }
      });
      faturamentoMensal.push({ mes: dois(mes + 1) + '/' + ano, valor: VD.arred(valor) });
      cursor.setMonth(cursor.getMonth() + 1);
    }

    var atual = metricasPeriodo(db, inicio, fim, usuario.perfil);
    return {
      atual: atual,
      anterior: metricasPeriodo(db, inicioAnterior, fimAnterior, usuario.perfil),
      graficos: {
        faturamentoMensal: faturamentoMensal,
        pedidosPorStatus: VD.STATUS.map(function (status) {
          return {
            status: status,
            qtd: db.pedidos.filter(function (p) { return p.status === status; }).length
          };
        }),
        vendasPorProduto: atual.rankingProdutos.map(function (r) {
          return { produto: r.nome, valor: r.valor };
        })
      }
    };
  }

  /* ---------------- Despacho das ações demo ---------------- */

  function executarDemo(acao, dados) {
    dados = dados || {};
    var db = carregarDB();
    var resultado;

    switch (acao) {
      case 'login': {
        var usuario = acharUsuario(db, dados.email);
        if (!usuario || usuario.senha !== texto(dados.senha)) {
          erro('E-mail ou senha incorretos.');
        }
        if (usuario.ativo === false) erro('Usuário desativado. Fale com o administrador.');
        var token = VD.uid() + VD.uid();
        db.sessoes[token] = usuario.email;
        resultado = { token: token, usuario: usuarioPublico(usuario) };
        break;
      }
      case 'logout': {
        var sessao = VD.sessao ? VD.sessao.get() : null;
        if (sessao && sessao.token) delete db.sessoes[sessao.token];
        resultado = { ok: true };
        break;
      }
      case 'catalogo':
        resultado = { precos: clone(db.precos), ferragens: clone(db.ferragens), catalogoCodificado: clone(db.ferragens.codificadas || VD.CATALOGO_FERRAGENS) };
        break;
      case 'criarPedido': resultado = acaoCriarPedido(db, dados); break;
      case 'acompanharPedido': resultado = acaoAcompanharPedido(db, dados); break;
      case 'listarPedidos': resultado = acaoListarPedidos(db, dados); break;
      case 'atualizarPedido': resultado = acaoAtualizarPedido(db, dados); break;
      case 'clientes': resultado = acaoClientes(db, dados); break;
      case 'produtosPrecos': resultado = acaoProdutosPrecos(db, dados); break;
      case 'estoque': resultado = acaoEstoque(db, dados); break;
      case 'financeiro': resultado = acaoFinanceiro(db, dados); break;
      case 'agenda': resultado = acaoAgenda(db, dados); break;
      case 'metricas': resultado = acaoMetricas(db, dados); break;
      case 'usuarios': resultado = acaoUsuarios(db, dados); break;
      default:
        erro('Ação desconhecida: ' + texto(acao));
    }

    salvarDB(db);
    return resultado;
  }

  /* ---------------- VD.api: servidor ou demo ---------------- */

  function chamarServidor(acao, dados) {
    var sessao = VD.sessao ? VD.sessao.get() : null;
    return fetch(config().API_URL, {
      method: 'POST',
      // text/plain evita o preflight de CORS no Apps Script;
      // o corpo continua sendo JSON.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        acao: acao,
        token: sessao ? sessao.token : null,
        dados: dados || {}
      })
    }).then(function (resposta) {
      return resposta.text().then(function (corpo) {
        var json = null;
        try { json = JSON.parse(corpo); } catch (e) { json = null; }
        if (!json) {
          throw new Error('Resposta inválida do servidor (HTTP ' + resposta.status + ').');
        }
        if (!resposta.ok || !json.ok) {
          throw new Error(json.erro || 'Erro no servidor. Tente novamente.');
        }
        return json.dados;
      });
    }, function () {
      throw new Error('Sem conexão com o servidor. Verifique a internet e tente novamente.');
    });
  }

  /**
   * Chama uma ação da API.
   * Resolve com `dados`; rejeita com Error(mensagem).
   * No logout, a sessão local é limpa sempre (mesmo se o servidor falhar).
   */
  VD.api = function (acao, dados) {
    var promessa = VD.modoDemo()
      ? Promise.resolve().then(function () { return executarDemo(acao, dados); })
      : chamarServidor(acao, dados);
    if (acao === 'logout') {
      promessa = promessa.then(function (resultado) {
        if (VD.sessao) VD.sessao.limpar();
        return resultado;
      }, function (e) {
        if (VD.sessao) VD.sessao.limpar();
        throw e;
      });
    }
    return promessa;
  };
})();
