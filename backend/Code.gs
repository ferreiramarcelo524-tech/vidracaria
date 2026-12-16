/**
 * ============================================================================
 * API DA VIDRAÇARIA — Google Apps Script (backend)
 * ============================================================================
 *
 * COMO PUBLICAR (resumo):
 *   1. Crie uma planilha Google e abra Extensões > Apps Script a partir dela
 *      (script vinculado à planilha), OU preencha ID_PLANILHA abaixo com o ID
 *      de uma planilha existente.
 *   2. Cole este arquivo como Code.gs, ajuste o fuso horário do projeto para
 *      America/Sao_Paulo (Configurações do projeto) e implante como
 *      "Aplicativo da Web" (executar como você; acesso conforme a necessidade
 *      do front-end).
 *   3. Na primeira chamada POST as abas são criadas e populadas (seed).
 *
 * *** ATENÇÃO — TROQUE A SENHA DO ADMINISTRADOR ***
 *   Usuário inicial criado no seed: admin@vidracaria.local / admin123
 *   (perfil administrador). Troque a senha imediatamente após o primeiro
 *   login, pela ação "usuarios" (op "salvar") ou editando a aba Usuarios
 *   apenas com hash+salt gerados pelo sistema (não grave senha em texto puro).
 *
 * CONTRATO DA API:
 *   - doPost(e): recebe JSON em e.postData.contents no formato
 *     { acao: "...", token: "...", dados: { ... } } e responde JSON
 *     { ok: true, dados: ... } ou { ok: false, erro: "mensagem" }.
 *   - doGet(e): responde texto simples indicando que a API está ativa.
 *   - Ações públicas: login, catalogo, criarPedido, acompanharPedido.
 *     (logout é idempotente: aceita token válido ou já expirado.)
 *   - Ações autenticadas: listarPedidos, atualizarPedido, clientes,
 *     produtosPrecos, estoque, financeiro, agenda, metricas, usuarios.
 *
 * ORGANIZAÇÃO DA PLANILHA:
 *   Abas criadas automaticamente com cabeçalhos, se não existirem:
 *   Config, Usuarios, Sessoes, Clientes, Produtos, Precos, Ferragens,
 *   Estoque, Pedidos, ItensPedido, Historico, Financeiro, Agenda,
 *   Cancelamentos.
 *
 *   Nas abas de entidades complexas (Pedidos, ItensPedido, Financeiro,
 *   Agenda, Clientes, Estoque — e também Produtos/Ferragens) existe uma
 *   coluna "json" com o objeto completo serializado, que é a fonte oficial
 *   lida pelo sistema, além de colunas-chave legíveis (numero, status,
 *   telefone, datas, total etc.) para a planilha ser utilizável manualmente
 *   (filtros, conferência, relatórios simples).
 *   IMPORTANTE: ao editar manualmente, altere também a coluna "json",
 *   pois é ela que o sistema lê; as colunas-chave são regravadas a partir
 *   do json a cada salvamento feito pela API.
 *   A aba Precos guarda uma linha por chave da tabela de preços
 *   (chave + valor_json). A aba Config guarda configurações gerais e a
 *   marca de que o seed já foi executado (para não recriar dados apagados
 *   de propósito, como o usuário admin).
 *
 * SEGURANÇA:
 *   - Senhas nunca são gravadas em texto puro: SHA-256 com salt aleatório
 *     via Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ...).
 *   - Sessões: token aleatório gravado na aba Sessoes com expiração de 8h;
 *     o token é validado em toda ação autenticada; logout invalida a sessão.
 *   - Preços são SEMPRE recalculados no servidor a partir da tabela da
 *     planilha; valores vindos do cliente são ignorados.
 *   - Custos só são retornados para administrador e vendedor; a margem das
 *     métricas vem null para os demais perfis; o catálogo público e o
 *     acompanhamento de pedido nunca expõem custos.
 *   - Toda chamada POST roda dentro de LockService.getScriptLock(), o que
 *     serializa as escritas e garante o número sequencial do pedido
 *     (VD-AAAA-0001) sem duplicidade.
 *
 * PERFIS E PERMISSÕES:
 *   - administrador: tudo. Desconto máximo de 30%.
 *   - vendedor: cria/edita pedidos e clientes, agenda, financeiro, estoque.
 *     Desconto máximo de 10%. Vê custos.
 *   - producao: só muda status para "Em produção"/"Pronto" e informa
 *     retrabalho; pode movimentar estoque e consultar agenda/pedidos.
 *     Desconto máximo de 0%. Não vê custos.
 *   - instalador: só a própria agenda e status "Em instalação"/"Entregue".
 *     Desconto máximo de 0%. Não vê custos.
 *   - cliente público (sem login): catálogo, criar pedido (desconto 0) e
 *     acompanhar o próprio pedido com número + telefone.
 *
 * FORMATO DO OBJETO "precos" (catálogo / produtosPrecos):
 *   {
 *     areaMinimaM2: 0, // sem mínimo aparente nas folhas reais (configurável)
 *     m2: { comum: {"4":160,"6":210,"8":280,"10":360},
 *           temperado: {...}, laminado: {...} },
 *     multiplicadorCor: { incolor:1, verde:1.08, fume:1.12, bronze:1.15 },
 *     acabamentoMetro:  { nenhum:0, lapidado:35, bisote:90 }, // R$/m linear
 *     precoFuro: 25,
 *     instalacao: { base:120, porM2:60 },
 *     custo: { vidroEAcabamento:0.55, ferragens:0.60, instalacao:0.70 }
 *            // frações (0–1); só administrador recebe este bloco
 *   }
 *   Por conveniência o retorno também traz os apelidos cor (=multiplicadorCor),
 *   acabamento (=acabamentoMetro) e furo (=precoFuro); ao salvar preços,
 *   qualquer um dos nomes é aceito.
 *
 * FÓRMULA DE PREÇO (por peça; valores monetários arredondados a 2 casas):
 *   areaReal       = (largura/1000) * (altura/1000)
 *   areaCobrada    = max(areaReal, areaMinimaM2)
 *   precoM2        = m2[tipo][espessura] * multiplicadorCor[cor]
 *   subtotalVidro  = areaCobrada * precoM2
 *   perimetro      = 2 * (largura + altura) / 1000          (metros)
 *   valorAcabamento= perimetro * acabamentoMetro[acabamento] + furos * precoFuro
 *   valorFerragens = preço da ferragem escolhida
 *   valorInstalacao= instalacao ? instalacao.base + instalacao.porM2*areaCobrada : 0
 *   total da peça  = subtotalVidro + valorAcabamento + valorFerragens
 *                    + valorInstalacao
 *   total do item  = total da peça * quantidade
 *   custo da peça  = 55% de (subtotalVidro + valorAcabamento)
 *                    + 60% de valorFerragens + 70% de valorInstalacao
 *
 * MÉTRICAS: razões (conversao, margemBruta, retrabalho, inadimplencia) são
 * retornadas como frações entre 0 e 1 (ex.: 0.35 = 35%).
 * ============================================================================
 */

// Se o script NÃO estiver vinculado a uma planilha, informe aqui o ID dela.
var ID_PLANILHA = '';

var VERSAO_API = '1.0.0';
var DURACAO_SESSAO_MS = 8 * 60 * 60 * 1000; // 8 horas

var PERFIS = ['administrador', 'vendedor', 'producao', 'instalador'];
var DESCONTO_MAXIMO_PCT = {
  administrador: 30,
  vendedor: 10,
  producao: 0,
  instalador: 0
};
var STATUS_PEDIDO = [
  'Novo', 'Orçado', 'Aprovado', 'Em produção',
  'Pronto', 'Em instalação', 'Entregue', 'Cancelado'
];
// Status que contam como venda para faturamento/métricas.
var STATUS_FATURAVEIS = ['Aprovado', 'Em produção', 'Pronto', 'Em instalação', 'Entregue'];

// Cabeçalhos de cada aba (ordem usada na criação; a leitura usa os nomes).
var ABAS = {
  Config:        ['chave', 'valor_json', 'atualizadoEm'],
  Usuarios:      ['email', 'nome', 'perfil', 'salt', 'hash', 'ativo', 'criadoEm', 'atualizadoEm'],
  Sessoes:       ['token', 'email', 'nome', 'perfil', 'criadoEm', 'expiraEm'],
  Clientes:      ['id', 'nome', 'telefone', 'email', 'atualizadoEm', 'json'],
  Produtos:      ['id', 'nome', 'ativo', 'atualizadoEm', 'json'],
  Precos:        ['chave', 'valor_json', 'atualizadoEm'],
  Ferragens:     ['id', 'produto', 'nome', 'preco', 'ativo', 'atualizadoEm', 'json'],
  Estoque:       ['id', 'tipo', 'nome', 'quantidade', 'minimo', 'atualizadoEm', 'json'],
  Pedidos:       ['numero', 'status', 'clienteNome', 'telefone', 'vendedor', 'criadoEm', 'atualizadoEm', 'total', 'json'],
  ItensPedido:   ['numero', 'itemId', 'produto', 'quantidade', 'total', 'json'],
  Historico:     ['numero', 'em', 'usuario', 'acao', 'detalhe'],
  Financeiro:    ['numero', 'entrada', 'formaPagamento', 'atualizadoEm', 'json'],
  Agenda:        ['id', 'numeroPedido', 'instalador', 'data', 'horaInicio', 'horaFim', 'atualizadoEm', 'json'],
  Cancelamentos: ['numero', 'em', 'usuario', 'motivo', 'total']
};

// ---------------------------------------------------------------------------
// Valores padrão (seed) — preços em R$
// ---------------------------------------------------------------------------

function precosPadrao_() {
  return {
    areaMinimaM2: 0, // sem mínimo aparente nas folhas reais (configurável)
    m2: {
      comum:     { '4': 160, '6': 210, '8': 280, '10': 360 },
      temperado: { '4': 280, '6': 340, '8': 430, '10': 540 },
      laminado:  { '4': 320, '6': 390, '8': 490, '10': 610 }
    },
    multiplicadorCor: { incolor: 1, verde: 1.08, fume: 1.12, bronze: 1.15 },
    acabamentoMetro:  { nenhum: 0, lapidado: 35, bisote: 90 },
    precoFuro: 25,
    instalacao: { base: 120, porM2: 60 },
    custo: { vidroEAcabamento: 0.55, ferragens: 0.60, instalacao: 0.70 }
  };
}

// Limites de medidas em mm por produto: largura/altura mínimas e máximas.
function limitesPadrao_() {
  return {
    vidro:   { largura: { min: 50,  max: 3000 }, altura: { min: 50,   max: 3000 } },
    porta:   { largura: { min: 500, max: 1200 }, altura: { min: 1800, max: 2400 } },
    janela:  { largura: { min: 300, max: 3000 }, altura: { min: 300,  max: 2000 } },
    box:     { largura: { min: 300, max: 2000 }, altura: { min: 1000, max: 2400 } },
    espelho: { largura: { min: 100, max: 3000 }, altura: { min: 100,  max: 3000 } },
    'porta-correr': { largura: { min: 600, max: 4000 }, altura: { min: 1800, max: 2600 } },
    'porta-correr-1f': { largura: { min: 500, max: 1500 }, altura: { min: 1800, max: 2600 } },
    'porta-pivotante': { largura: { min: 500, max: 1200 }, altura: { min: 1800, max: 2600 } },
    'janela-2f': { largura: { min: 300, max: 3000 }, altura: { min: 300, max: 2000 } },
    'janela-4f': { largura: { min: 600, max: 4000 }, altura: { min: 300, max: 2000 } },
    'light-holder': { largura: { min: 900, max: 4000 }, altura: { min: 1800, max: 2600 } },
    basculante: { largura: { min: 200, max: 2000 }, altura: { min: 200, max: 2000 } },
    'box-pia': { largura: { min: 300, max: 2400 }, altura: { min: 300, max: 1400 } },
    fixo: { largura: { min: 50, max: 4000 }, altura: { min: 50, max: 3000 } }
  };
}

function produtosPadrao_() {
  var limites = limitesPadrao_();
  return [
    { id: 'vidro',   nome: 'Vidro',   descricao: 'Vidro avulso sob medida', ativo: true, limites: limites.vidro },
    { id: 'porta',   nome: 'Porta',   descricao: 'Porta de vidro',          ativo: true, limites: limites.porta },
    { id: 'janela',  nome: 'Janela',  descricao: 'Janela de vidro',         ativo: true, limites: limites.janela },
    { id: 'box',     nome: 'Box',     descricao: 'Box de banheiro',         ativo: true, limites: limites.box },
    { id: 'espelho', nome: 'Espelho', descricao: 'Espelho sob medida',      ativo: true, limites: limites.espelho },
    { id: 'porta-correr', nome: 'Porta de correr 2 folhas', descricao: 'Porta de correr com transpasse', ativo: true, limites: limites['porta-correr'] },
    { id: 'box-pia', nome: 'Box-pia de correr', descricao: 'Box-pia 2 folhas com perfil', ativo: true, limites: limites['box-pia'] },
    { id: 'porta-correr-1f', nome: 'Porta de correr 1 folha', descricao: 'Obra +50/+50; padrão peça=vao', ativo: true, limites: limites['porta-correr-1f'] },
    { id: 'porta-pivotante', nome: 'Porta pivotante', descricao: 'Pivôs 1101/1103, fechadura 1520', ativo: true, limites: limites['porta-pivotante'] },
    { id: 'janela-2f', nome: 'Janela 2 folhas', descricao: 'Móvel + fixo', ativo: true, limites: limites['janela-2f'] },
    { id: 'janela-4f', nome: 'Janela 4 folhas', descricao: '2 fixos + 2 móveis', ativo: true, limites: limites['janela-4f'] },
    { id: 'light-holder', nome: 'Sistema Light Holder 3 folhas', descricao: 'Laterais móveis + central fixa', ativo: true, limites: limites['light-holder'] },
    { id: 'basculante', nome: 'Basculante / fixo com presilhas', descricao: 'Presilhas 1123/1523', ativo: true, limites: limites.basculante },
    { id: 'fixo', nome: 'Vidro fixo', descricao: 'Painel fixo', ativo: true, limites: limites.fixo }
  ];
}

// Catálogo de perfis/ferragens codificadas (projetos/orçamentos reais
// da loja; preços de exemplo editáveis). Sufixo -PT = preto.
function catalogoCodificadoPadrao_() {
  return [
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
}

function ferragensPadrao_() {
  function f(produto, id, nome, preco) {
    return { id: id, produto: produto, nome: nome, preco: preco, ativo: true };
  }
  return [
    f('vidro',   'nenhuma',             'Nenhuma',                        0),
    f('vidro',   'botoes-fixacao',      'Botões de fixação (par)',        45),
    f('porta',   'nenhuma',             'Nenhuma',                        0),
    f('porta',   'kit-porta-pivotante', 'Kit porta pivotante',            380),
    f('porta',   'kit-porta-correr',    'Kit porta de correr',            520),
    f('porta',   'puxador-inox',        'Puxador inox',                   180),
    f('janela',  'nenhuma',             'Nenhuma',                        0),
    f('janela',  'kit-janela-correr',   'Kit janela de correr',           240),
    f('janela',  'kit-janela-maximar',  'Kit janela maxim-ar',            190),
    f('box',     'nenhuma',             'Nenhuma',                        0),
    f('box',     'kit-box-correr',      'Kit box de correr',              320),
    f('box',     'kit-box-abrir',       'Kit box de abrir',               290),
    f('espelho', 'nenhuma',             'Nenhuma',                        0),
    f('espelho', 'botoes-espelho',      'Botões para espelho',            35),
    f('espelho', 'moldura-aluminio',    'Moldura de alumínio',            140),
    f('porta-correr', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('porta-correr', 'kit-porta-correr', 'Kit porta de correr', 520),
    f('box-pia', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('box-pia', 'kit-box-pia', 'Kit box-pia de correr', 260),
    f('fixo', 'nenhuma', 'Nenhuma', 0),
    f('fixo', 'botoes-fixacao', 'Botões de fixação (par)', 45),
    f('porta-correr-1f', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('porta-correr-1f', 'kit-porta-correr', 'Kit porta de correr', 520),
    f('porta-pivotante', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('porta-pivotante', 'kit-porta-pivotante', 'Kit porta pivotante', 380),
    f('janela-2f', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('janela-2f', 'kit-janela-correr', 'Kit janela de correr', 240),
    f('janela-4f', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('janela-4f', 'kit-janela-correr', 'Kit janela de correr', 240),
    f('light-holder', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('light-holder', 'kit-light-holder', 'Kit Light Holder', 650),
    f('basculante', 'nenhuma', 'Nenhuma (só codificadas)', 0),
    f('basculante', 'kit-basculante', 'Kit basculante/presilhas', 120)
  ].concat(catalogoCodificadoPadrao_().map(function (c) {
    return { id: c.codigo, produto: 'codificada', nome: c.descricao, preco: c.preco,
             ativo: true, codigo: c.codigo, descricao: c.descricao,
             categoria: c.categoria, cor: c.cor, unidade: c.unidade,
             codigoDesenho: c.codigoDesenho || '' };
  }));
}

// ---------------------------------------------------------------------------
// Entradas HTTP
// ---------------------------------------------------------------------------

function doGet(e) {
  return ContentService
    .createTextOutput('API da Vidraçaria ativa. Versão ' + VERSAO_API + '. Use POST com JSON {acao, token, dados}.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var travou = false;
  try {
    // Serializa todas as chamadas: evita duplicidade de número de pedido e
    // conflitos de escrita simultânea na planilha.
    travou = lock.tryLock(30000);
    if (!travou) {
      throw new Error('Sistema ocupado no momento. Tente novamente em alguns segundos.');
    }

    var corpo = {};
    if (e && e.postData && e.postData.contents) {
      try {
        corpo = JSON.parse(e.postData.contents);
      } catch (erroParse) {
        throw new Error('Corpo da requisição não é um JSON válido.');
      }
    }
    var acao = texto_(corpo.acao);
    var dados = (corpo.dados && typeof corpo.dados === 'object') ? corpo.dados : {};
    var token = texto_(corpo.token || dados.token);
    if (!acao) throw new Error('Ação não informada.');

    garantirEstrutura_();

    var resultado = despachar_(acao, token, dados);
    return responderJson_({ ok: true, dados: resultado });
  } catch (erro) {
    Logger.log('Erro na API: ' + (erro && erro.stack ? erro.stack : erro));
    return responderJson_({ ok: false, erro: mensagemErro_(erro) });
  } finally {
    if (travou) lock.releaseLock();
  }
}

function responderJson_(objeto) {
  return ContentService
    .createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

function mensagemErro_(erro) {
  if (erro && erro.message) return String(erro.message);
  return 'Erro inesperado no servidor.';
}

// ---------------------------------------------------------------------------
// Roteador de ações
// ---------------------------------------------------------------------------

function despachar_(acao, token, dados) {
  switch (acao) {
    // Públicas
    case 'login':            return acaoLogin_(dados);
    case 'logout':           return acaoLogout_(token);
    case 'catalogo':         return acaoCatalogo_();
    case 'criarPedido':      return acaoCriarPedido_(token, dados);
    case 'acompanharPedido': return acaoAcompanharPedido_(dados);

    // Autenticadas
    case 'listarPedidos':    return acaoListarPedidos_(exigirLogin_(token), dados);
    case 'atualizarPedido':  return acaoAtualizarPedido_(exigirLogin_(token), dados);
    case 'clientes':         return acaoClientes_(exigirLogin_(token), dados);
    case 'produtosPrecos':   return acaoProdutosPrecos_(exigirLogin_(token), dados);
    case 'estoque':          return acaoEstoque_(exigirLogin_(token), dados);
    case 'financeiro':       return acaoFinanceiro_(exigirLogin_(token), dados);
    case 'agenda':           return acaoAgenda_(exigirLogin_(token), dados);
    case 'metricas':         return acaoMetricas_(exigirLogin_(token), dados);
    case 'usuarios':         return acaoUsuarios_(exigirLogin_(token), dados);

    default:
      throw new Error('Ação desconhecida: "' + acao + '".');
  }
}

// ---------------------------------------------------------------------------
// Autenticação e sessões
// ---------------------------------------------------------------------------

function hashSenha_(salt, senha) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, salt + senha, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function gerarToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function acaoLogin_(dados) {
  var email = texto_(dados.email).toLowerCase();
  var senha = (dados.senha === undefined || dados.senha === null) ? '' : String(dados.senha);
  if (!email || !senha) throw new Error('Informe e-mail e senha.');

  limparSessoesExpiradas_();

  var usuario = buscarUsuarioPorEmail_(email);
  // Mensagem genérica para não revelar se o e-mail existe.
  if (!usuario || !usuario.ativo || hashSenha_(usuario.salt, senha) !== usuario.hash) {
    throw new Error('E-mail ou senha inválidos.');
  }

  var agora = new Date();
  var expira = new Date(agora.getTime() + DURACAO_SESSAO_MS);
  var token = gerarToken_();
  inserirRegistro_('Sessoes', {
    token: token,
    email: usuario.email,
    nome: usuario.nome,
    perfil: usuario.perfil,
    criadoEm: agora.toISOString(),
    expiraEm: expira.toISOString()
  });

  return {
    token: token,
    expiraEm: expira.toISOString(),
    usuario: { nome: usuario.nome, email: usuario.email, perfil: usuario.perfil }
  };
}

function acaoLogout_(token) {
  if (token) {
    excluirRegistrosPorValor_('Sessoes', 'token', token);
  }
  return { mensagem: 'Logout realizado.' };
}

/** Valida o token e devolve {nome, email, perfil} ou null se inválido/expirado. */
function validarToken_(token) {
  if (!token) return null;
  var sessoes = lerRegistros_('Sessoes');
  var sessao = null;
  for (var i = 0; i < sessoes.length; i++) {
    if (String(sessoes[i].token) === token) { sessao = sessoes[i]; break; }
  }
  if (!sessao) return null;

  var expira = parseData_(sessao.expiraEm);
  if (!expira || expira.getTime() <= new Date().getTime()) {
    excluirRegistrosPorValor_('Sessoes', 'token', token);
    return null;
  }

  // Relê o usuário para refletir mudanças de perfil/ativação imediatamente.
  var usuario = buscarUsuarioPorEmail_(String(sessao.email).toLowerCase());
  if (!usuario || !usuario.ativo) return null;
  return { nome: usuario.nome, email: usuario.email, perfil: usuario.perfil };
}

function exigirLogin_(token) {
  var usuario = validarToken_(token);
  if (!usuario) throw new Error('Sessão inválida ou expirada. Faça login novamente.');
  return usuario;
}

function exigirPerfil_(usuario, perfisPermitidos, mensagem) {
  if (perfisPermitidos.indexOf(usuario.perfil) === -1) {
    throw new Error(mensagem || 'Seu perfil (' + usuario.perfil + ') não tem permissão para esta operação.');
  }
}

function podeVerCustos_(usuario) {
  return !!usuario && (usuario.perfil === 'administrador' || usuario.perfil === 'vendedor');
}

function limparSessoesExpiradas_() {
  var agora = new Date().getTime();
  var sessoes = lerRegistros_('Sessoes');
  var linhas = [];
  for (var i = 0; i < sessoes.length; i++) {
    var expira = parseData_(sessoes[i].expiraEm);
    if (!expira || expira.getTime() <= agora) linhas.push(sessoes[i]._linha);
  }
  excluirLinhas_('Sessoes', linhas);
}

function buscarUsuarioPorEmail_(email) {
  var usuarios = lerRegistros_('Usuarios');
  for (var i = 0; i < usuarios.length; i++) {
    if (String(usuarios[i].email).toLowerCase() === email) {
      return {
        _linha: usuarios[i]._linha,
        email: String(usuarios[i].email).toLowerCase(),
        nome: String(usuarios[i].nome || ''),
        perfil: String(usuarios[i].perfil || ''),
        salt: String(usuarios[i].salt || ''),
        hash: String(usuarios[i].hash || ''),
        ativo: paraBooleano_(usuarios[i].ativo, true),
        criadoEm: textoData_(usuarios[i].criadoEm),
        atualizadoEm: textoData_(usuarios[i].atualizadoEm)
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Infraestrutura de planilha
// ---------------------------------------------------------------------------

function planilha_() {
  var ss = ID_PLANILHA
    ? SpreadsheetApp.openById(ID_PLANILHA)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Planilha não encontrada. Vincule o script a uma planilha ou preencha ID_PLANILHA no topo do Code.gs.');
  }
  return ss;
}

function aba_(nome) {
  var sheet = planilha_().getSheetByName(nome);
  if (!sheet) throw new Error('Aba "' + nome + '" não encontrada na planilha.');
  return sheet;
}

/** Cria abas/cabeçalhos que faltarem e executa o seed na primeira vez. */
function garantirEstrutura_() {
  var ss = planilha_();
  var nomes = Object.keys(ABAS);
  for (var i = 0; i < nomes.length; i++) {
    garantirAba_(ss, nomes[i], ABAS[nomes[i]]);
  }
  if (!lerConfig_('seedRealizado') || !lerConfig_('seedProjetoV3')) {
    executarSeed_();
    gravarConfig_('seedProjetoV3', { em: agoraISO_() });
  }
}

function garantirAba_(ss, nome, cabecalhos) {
  var sheet = ss.getSheetByName(nome);
  if (!sheet) {
    sheet = ss.insertSheet(nome);
    sheet.getRange(1, 1, 1, cabecalhos.length).setValues([cabecalhos]);
    formatarCabecalho_(sheet, cabecalhos.length);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, cabecalhos.length).setValues([cabecalhos]);
    formatarCabecalho_(sheet, cabecalhos.length);
    return sheet;
  }
  // Acrescenta cabeçalhos que estejam faltando, sem apagar dados existentes.
  var atuais = cabecalhosReais_(sheet);
  var faltantes = [];
  for (var i = 0; i < cabecalhos.length; i++) {
    if (atuais.indexOf(cabecalhos[i]) === -1) faltantes.push(cabecalhos[i]);
  }
  if (faltantes.length > 0) {
    sheet.getRange(1, atuais.length + 1, 1, faltantes.length).setValues([faltantes]);
  }
  return sheet;
}

function formatarCabecalho_(sheet, quantidadeColunas) {
  sheet.getRange(1, 1, 1, quantidadeColunas)
    .setFontWeight('bold')
    .setBackground('#e8eef5');
  sheet.setFrozenRows(1);
}

function cabecalhosReais_(sheet) {
  var ultimaColuna = Math.max(sheet.getLastColumn(), 1);
  var valores = sheet.getRange(1, 1, 1, ultimaColuna).getValues()[0];
  var cabecalhos = [];
  for (var i = 0; i < valores.length; i++) {
    cabecalhos.push(String(valores[i] || '').trim());
  }
  while (cabecalhos.length > 0 && cabecalhos[cabecalhos.length - 1] === '') {
    cabecalhos.pop();
  }
  return cabecalhos;
}

/** Lê todas as linhas de dados da aba como objetos {coluna: valor, _linha: n}. */
function lerRegistros_(nomeAba) {
  var sheet = aba_(nomeAba);
  var ultimaLinha = sheet.getLastRow();
  if (ultimaLinha < 2) return [];
  var cabecalhos = cabecalhosReais_(sheet);
  var valores = sheet.getRange(2, 1, ultimaLinha - 1, cabecalhos.length).getValues();
  var registros = [];
  for (var i = 0; i < valores.length; i++) {
    var registro = { _linha: i + 2 };
    var vazia = true;
    for (var j = 0; j < cabecalhos.length; j++) {
      if (!cabecalhos[j]) continue;
      registro[cabecalhos[j]] = valores[i][j];
      if (valores[i][j] !== '' && valores[i][j] !== null && valores[i][j] !== undefined) {
        vazia = false;
      }
    }
    if (!vazia) registros.push(registro);
  }
  return registros;
}

function montarLinha_(cabecalhos, valoresPorColuna) {
  var linha = [];
  for (var i = 0; i < cabecalhos.length; i++) {
    var valor = valoresPorColuna[cabecalhos[i]];
    linha.push(valor === undefined || valor === null ? '' : valor);
  }
  return linha;
}

function inserirRegistro_(nomeAba, valoresPorColuna) {
  var sheet = aba_(nomeAba);
  var cabecalhos = cabecalhosReais_(sheet);
  sheet.appendRow(montarLinha_(cabecalhos, valoresPorColuna));
  return sheet.getLastRow();
}

function atualizarRegistro_(nomeAba, numeroLinha, valoresPorColuna) {
  var sheet = aba_(nomeAba);
  var cabecalhos = cabecalhosReais_(sheet);
  // Preserva valores de colunas não informadas.
  var atuais = sheet.getRange(numeroLinha, 1, 1, cabecalhos.length).getValues()[0];
  var mesclado = {};
  for (var i = 0; i < cabecalhos.length; i++) {
    mesclado[cabecalhos[i]] = atuais[i];
  }
  var chaves = Object.keys(valoresPorColuna);
  for (var k = 0; k < chaves.length; k++) {
    mesclado[chaves[k]] = valoresPorColuna[chaves[k]];
  }
  sheet.getRange(numeroLinha, 1, 1, cabecalhos.length)
    .setValues([montarLinha_(cabecalhos, mesclado)]);
}

function excluirLinhas_(nomeAba, numerosLinhas) {
  if (!numerosLinhas || numerosLinhas.length === 0) return;
  var sheet = aba_(nomeAba);
  var ordenadas = numerosLinhas.slice().sort(function (a, b) { return b - a; });
  for (var i = 0; i < ordenadas.length; i++) {
    if (ordenadas[i] >= 2 && ordenadas[i] <= sheet.getLastRow()) {
      sheet.deleteRow(ordenadas[i]);
    }
  }
}

/** Exclui linhas em que a coluna é igual ao valor (comparação como texto). */
function excluirRegistrosPorValor_(nomeAba, coluna, valor) {
  var registros = lerRegistros_(nomeAba);
  var linhas = [];
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i][coluna]) === String(valor)) linhas.push(registros[i]._linha);
  }
  excluirLinhas_(nomeAba, linhas);
  return linhas.length;
}

/**
 * Insere ou atualiza um registro localizado por uma coluna-chave.
 * Devolve o número da linha gravada.
 */
function gravarPorChave_(nomeAba, colunaChave, valorChave, valoresPorColuna) {
  var registros = lerRegistros_(nomeAba);
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i][colunaChave]) === String(valorChave)) {
      atualizarRegistro_(nomeAba, registros[i]._linha, valoresPorColuna);
      return registros[i]._linha;
    }
  }
  return inserirRegistro_(nomeAba, valoresPorColuna);
}

/** Lê entidades da coluna "json" de uma aba. */
function lerEntidades_(nomeAba) {
  var registros = lerRegistros_(nomeAba);
  var entidades = [];
  for (var i = 0; i < registros.length; i++) {
    var bruto = registros[i].json;
    if (bruto === '' || bruto === null || bruto === undefined) continue;
    var entidade;
    try {
      entidade = JSON.parse(String(bruto));
    } catch (erro) {
      throw new Error('Dados corrompidos na aba ' + nomeAba + ', linha ' + registros[i]._linha + ' (coluna json inválida).');
    }
    entidade._linha = registros[i]._linha;
    entidades.push(entidade);
  }
  return entidades;
}

function semLinha_(entidade) {
  var copia = clonar_(entidade);
  delete copia._linha;
  return copia;
}

// ---------------------------------------------------------------------------
// Config e seed inicial
// ---------------------------------------------------------------------------

function lerConfig_(chave) {
  var registros = lerRegistros_('Config');
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i].chave) === chave) {
      try {
        return JSON.parse(String(registros[i].valor_json));
      } catch (erro) {
        return null;
      }
    }
  }
  return null;
}

function gravarConfig_(chave, valor) {
  gravarPorChave_('Config', 'chave', chave, {
    chave: chave,
    valor_json: JSON.stringify(valor),
    atualizadoEm: agoraISO_()
  });
}

/**
 * Seed da primeira execução: preços padrão, produtos, ferragens e o usuário
 * administrador inicial. É idempotente por chave (se interrompido no meio,
 * a próxima chamada completa o que faltar) e roda uma única vez, controlado
 * pela marca "seedRealizado" na aba Config.
 */
function executarSeed_() {
  var agora = agoraISO_();

  // Preços padrão (uma linha por chave).
  var precos = precosPadrao_();
  var chavesPrecos = Object.keys(precos);
  for (var i = 0; i < chavesPrecos.length; i++) {
    var chave = chavesPrecos[i];
    var existentes = lerRegistros_('Precos');
    var jaExiste = false;
    for (var j = 0; j < existentes.length; j++) {
      if (String(existentes[j].chave) === chave) { jaExiste = true; break; }
    }
    if (!jaExiste) {
      inserirRegistro_('Precos', {
        chave: chave,
        valor_json: JSON.stringify(precos[chave]),
        atualizadoEm: agora
      });
    }
  }

  // Produtos padrão.
  var produtosExistentes = lerEntidades_('Produtos');
  var produtos = produtosPadrao_();
  for (var p = 0; p < produtos.length; p++) {
    var produtoExiste = false;
    for (var q = 0; q < produtosExistentes.length; q++) {
      if (produtosExistentes[q].id === produtos[p].id) { produtoExiste = true; break; }
    }
    if (!produtoExiste) gravarProduto_(produtos[p]);
  }

  // Ferragens padrão (chave = produto + id, pois "nenhuma" se repete).
  var ferragensExistentes = lerEntidades_('Ferragens');
  var ferragens = ferragensPadrao_();
  for (var f = 0; f < ferragens.length; f++) {
    var ferragemExiste = false;
    for (var g = 0; g < ferragensExistentes.length; g++) {
      if (ferragensExistentes[g].produto === ferragens[f].produto &&
          ferragensExistentes[g].id === ferragens[f].id) {
        ferragemExiste = true;
        break;
      }
    }
    if (!ferragemExiste) gravarFerragem_(ferragens[f]);
  }

  // Usuário administrador inicial.
  // *** TROQUE ESTA SENHA (admin123) logo após o primeiro login! ***
  if (!buscarUsuarioPorEmail_('admin@vidracaria.local')) {
    var salt = Utilities.getUuid();
    inserirRegistro_('Usuarios', {
      email: 'admin@vidracaria.local',
      nome: 'Administrador',
      perfil: 'administrador',
      salt: salt,
      hash: hashSenha_(salt, 'admin123'),
      ativo: true,
      criadoEm: agora,
      atualizadoEm: agora
    });
  }

  gravarConfig_('loja', { nome: 'Vidraçaria', versaoApi: VERSAO_API });
  gravarConfig_('seedRealizado', { em: agora, versaoApi: VERSAO_API });
}

// ---------------------------------------------------------------------------
// Tabela de preços
// ---------------------------------------------------------------------------

/** Aceita os apelidos cor/acabamento/furo e normaliza para os nomes oficiais. */
function normalizarChavesPrecos_(precos) {
  if (!precos || typeof precos !== 'object') return {};
  var copia = clonar_(precos);
  if (copia.multiplicadorCor === undefined && copia.cor !== undefined) {
    copia.multiplicadorCor = copia.cor;
  }
  if (copia.multiplicadorCor === undefined && copia.corMult !== undefined) {
    copia.multiplicadorCor = copia.corMult;
  }
  if (copia.instalacao === undefined &&
      (copia.instalacaoBase !== undefined || copia.instalacaoM2 !== undefined)) {
    copia.instalacao = {
      base: Number(copia.instalacaoBase) || 0,
      porM2: Number(copia.instalacaoM2) || 0
    };
  }
  if (copia.acabamentoMetro === undefined && copia.acabamento !== undefined) {
    copia.acabamentoMetro = copia.acabamento;
  }
  if (copia.precoFuro === undefined && copia.furo !== undefined) {
    copia.precoFuro = copia.furo;
  }
  delete copia.cor;
  delete copia.corMult;
  delete copia.instalacaoBase;
  delete copia.instalacaoM2;
  delete copia.acabamento;
  delete copia.furo;
  // Custo pode vir como fração (0.55) ou percentual (55); normaliza p/ fração.
  if (copia.custo && typeof copia.custo === 'object') {
    var chavesCusto = Object.keys(copia.custo);
    for (var i = 0; i < chavesCusto.length; i++) {
      var valor = Number(copia.custo[chavesCusto[i]]);
      if (isFinite(valor) && valor > 1 && valor <= 100) {
        copia.custo[chavesCusto[i]] = valor / 100;
      }
    }
  }
  return copia;
}

/** Lê os preços da planilha, completando com os padrões o que faltar. */
function lerPrecos_() {
  var gravados = {};
  var registros = lerRegistros_('Precos');
  for (var i = 0; i < registros.length; i++) {
    try {
      gravados[String(registros[i].chave)] = JSON.parse(String(registros[i].valor_json));
    } catch (erro) {
      // Linha inválida é ignorada e o padrão assume o lugar.
    }
  }
  var precos = mesclarProfundo_(precosPadrao_(), normalizarChavesPrecos_(gravados));
  return comApelidosPrecos_(precos);
}

function comApelidosPrecos_(precos) {
  var copia = clonar_(precos);
  copia.cor = clonar_(copia.multiplicadorCor);
  copia.corMult = clonar_(copia.multiplicadorCor);
  copia.acabamento = clonar_(copia.acabamentoMetro);
  copia.furo = copia.precoFuro;
  if (copia.instalacao) {
    copia.instalacaoBase = copia.instalacao.base;
    copia.instalacaoM2 = copia.instalacao.porM2;
  }
  return copia;
}

/** Preços para exibição: sem o bloco de custos, salvo para administrador. */
function precosParaExibicao_(precos, incluirCusto) {
  var copia = clonar_(precos);
  if (!incluirCusto) delete copia.custo;
  return copia;
}

function validarPrecos_(precos) {
  function numeroPositivo(valor, rotulo, permitirZero) {
    var n = Number(valor);
    if (!isFinite(n) || n < 0 || (!permitirZero && n === 0)) {
      throw new Error('Preço inválido para ' + rotulo + ': "' + valor + '".');
    }
    return n;
  }

  numeroPositivo(precos.areaMinimaM2, 'área mínima (m²)', false);
  numeroPositivo(precos.precoFuro, 'preço do furo', true);

  var tipos = Object.keys(precos.m2 || {});
  if (tipos.length === 0) throw new Error('A tabela de preços precisa de ao menos um tipo de vidro.');
  for (var i = 0; i < tipos.length; i++) {
    var espessuras = Object.keys(precos.m2[tipos[i]] || {});
    if (espessuras.length === 0) {
      throw new Error('Informe os preços por espessura do tipo "' + tipos[i] + '".');
    }
    for (var j = 0; j < espessuras.length; j++) {
      numeroPositivo(precos.m2[tipos[i]][espessuras[j]],
        'm² ' + tipos[i] + ' ' + espessuras[j] + 'mm', false);
    }
  }

  var cores = Object.keys(precos.multiplicadorCor || {});
  if (cores.length === 0) throw new Error('Informe os multiplicadores de cor.');
  for (var c = 0; c < cores.length; c++) {
    numeroPositivo(precos.multiplicadorCor[cores[c]], 'multiplicador da cor ' + cores[c], false);
  }

  var acabamentos = Object.keys(precos.acabamentoMetro || {});
  if (acabamentos.length === 0) throw new Error('Informe os preços de acabamento.');
  for (var a = 0; a < acabamentos.length; a++) {
    numeroPositivo(precos.acabamentoMetro[acabamentos[a]], 'acabamento ' + acabamentos[a], true);
  }

  if (!precos.instalacao) throw new Error('Informe os valores de instalação.');
  numeroPositivo(precos.instalacao.base, 'instalação (base)', true);
  numeroPositivo(precos.instalacao.porM2, 'instalação (por m²)', true);

  if (!precos.custo) throw new Error('Informe os percentuais de custo.');
  var chavesCusto = ['vidroEAcabamento', 'ferragens', 'instalacao'];
  for (var k = 0; k < chavesCusto.length; k++) {
    var fracao = Number(precos.custo[chavesCusto[k]]);
    if (!isFinite(fracao) || fracao < 0 || fracao > 1) {
      throw new Error('Percentual de custo inválido para ' + chavesCusto[k] + ' (use fração entre 0 e 1).');
    }
  }
}

function gravarPrecos_(precos) {
  var oficiais = normalizarChavesPrecos_(precos);
  var chaves = Object.keys(precosPadrao_());
  var agora = agoraISO_();
  for (var i = 0; i < chaves.length; i++) {
    gravarPorChave_('Precos', 'chave', chaves[i], {
      chave: chaves[i],
      valor_json: JSON.stringify(oficiais[chaves[i]]),
      atualizadoEm: agora
    });
  }
}

// ---------------------------------------------------------------------------
// Produtos e ferragens
// ---------------------------------------------------------------------------

function lerProdutos_() {
  return lerEntidades_('Produtos').map(function (produto) {
    var copia = semLinha_(produto);
    copia.ativo = paraBooleano_(copia.ativo, true);
    copia.limites = normalizarLimites_(copia.limites, copia.id);
    return copia;
  });
}

function lerFerragens_() {
  return lerEntidades_('Ferragens').map(function (ferragem) {
    var copia = semLinha_(ferragem);
    copia.ativo = paraBooleano_(copia.ativo, true);
    copia.preco = Number(copia.preco) || 0;
    return copia;
  });
}

function gravarProduto_(produto) {
  var registros = lerRegistros_('Produtos');
  var valores = {
    id: produto.id,
    nome: produto.nome,
    ativo: produto.ativo !== false,
    atualizadoEm: agoraISO_(),
    json: JSON.stringify(produto)
  };
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i].id) === String(produto.id)) {
      atualizarRegistro_('Produtos', registros[i]._linha, valores);
      return;
    }
  }
  inserirRegistro_('Produtos', valores);
}

function gravarFerragem_(ferragem) {
  var registros = lerRegistros_('Ferragens');
  var valores = {
    id: ferragem.id,
    produto: ferragem.produto,
    nome: ferragem.nome,
    preco: Number(ferragem.preco) || 0,
    ativo: ferragem.ativo !== false,
    atualizadoEm: agoraISO_(),
    json: JSON.stringify(ferragem)
  };
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i].id) === String(ferragem.id) &&
        String(registros[i].produto) === String(ferragem.produto)) {
      atualizarRegistro_('Ferragens', registros[i]._linha, valores);
      return;
    }
  }
  inserirRegistro_('Ferragens', valores);
}

/**
 * Normaliza limites de medidas. Aceita
 * {largura:{min,max}, altura:{min,max}} ou o formato plano
 * {larguraMin, larguraMax, alturaMin, alturaMax}.
 */
function normalizarLimites_(limites, produtoId) {
  var padrao = limitesPadrao_()[produtoId] || limitesPadrao_().vidro;
  if (!limites || typeof limites !== 'object') return clonar_(padrao);

  function faixa(objFaixa, minPlano, maxPlano, faixaPadrao) {
    var min = objFaixa && objFaixa.min !== undefined ? Number(objFaixa.min) : Number(minPlano);
    var max = objFaixa && objFaixa.max !== undefined ? Number(objFaixa.max) : Number(maxPlano);
    if (!isFinite(min) || min <= 0) min = faixaPadrao.min;
    if (!isFinite(max) || max <= 0) max = faixaPadrao.max;
    if (max < min) {
      var troca = min; min = max; max = troca;
    }
    return { min: min, max: max };
  }

  return {
    largura: faixa(limites.largura, limites.larguraMin, limites.larguraMax, padrao.largura),
    altura: faixa(limites.altura, limites.alturaMin, limites.alturaMax, padrao.altura)
  };
}

function acaoCatalogo_() {
  var precos = lerPrecos_();
  var produtos = lerProdutos_().filter(function (p) { return p.ativo; });
  var idsAtivos = produtos.map(function (p) { return p.id; });
  var ferragens = lerFerragens_().filter(function (f) {
    return f.ativo && idsAtivos.indexOf(f.produto) !== -1;
  });
  return {
    precos: precosParaExibicao_(precos, false),
    produtos: produtos,
    ferragens: ferragens,
    catalogoCodificado: lerFerragens_().filter(function (f) { return f.produto === 'codificada' && f.ativo; })
  };
}

// ---------------------------------------------------------------------------
// Cálculo de itens (sempre no servidor, a partir da tabela da planilha)
// ---------------------------------------------------------------------------

function contextoCalculo_() {
  return {
    precos: lerPrecos_(),
    produtos: lerProdutos_(),
    ferragens: lerFerragens_()
  };
}

function buscarProduto_(contexto, produtoId) {
  for (var i = 0; i < contexto.produtos.length; i++) {
    if (contexto.produtos[i].id === produtoId) return contexto.produtos[i];
  }
  return null;
}

function buscarFerragem_(contexto, produtoId, ferragemId) {
  for (var i = 0; i < contexto.ferragens.length; i++) {
    if (contexto.ferragens[i].produto === produtoId &&
        contexto.ferragens[i].id === ferragemId) {
      return contexto.ferragens[i];
    }
  }
  return null;
}


// Regras vão -> peça observadas nas folhas reais (espelho do front).
var DESCONTOS_PADRAO_ = {
  'porta-correr': { transpasse: -16, descontoAltura: 15, descontoLargura: 0 },
  'porta-correr-1f': { transpasse: 0, descontoAltura: 0, descontoLargura: 0, acrescimo: 50 },
  'porta-pivotante': { transpasse: 0, descontoAltura: 15, descontoLargura: 10 },
  porta: { transpasse: 0, descontoAltura: 15, descontoLargura: 10 },
  box: { transpasse: 50, descontoAlturaMovel: 20, descontoAlturaFixo: 55, diferencaLargura: 50 },
  'box-pia': { transpasse: 30, descontoAltura: 30, descontoLargura: 0 },
  janela: { transpasse: 51, descontoAlturaMovel: 20, descontoAlturaFixo: 60, diferencaLargura: 50 },
  'janela-2f': { transpasse: 51, descontoAlturaMovel: 20, descontoAlturaFixo: 60, diferencaLargura: 50 },
  'janela-4f': { transpasse: 0, descontoAlturaMovel: 20, descontoAlturaFixo: 60 },
  'light-holder': { transpasse: 30, descontoAltura: 60, descontoLargura: 0 },
  basculante: { transpasse: 0, descontoAltura: 10, descontoLargura: 10 },
  fixo: { transpasse: 0, descontoAltura: 10, descontoLargura: 10 }
};

function gerarPecas_(itemBruto, largura, altura, rotulo) {
  if (Array.isArray(itemBruto.pecas) && itemBruto.pecas.length) {
    return itemBruto.pecas.map(function (peca) {
      var larg = Number(peca.largura), alt = Number(peca.altura);
      var qtd = Number(peca.quantidade != null ? peca.quantidade : (peca.qtd != null ? peca.qtd : 1));
      if (!isFinite(larg) || larg <= 0 || !isFinite(alt) || alt <= 0) {
        throw new Error(rotulo + ': peça com medida inválida.');
      }
      if (!isFinite(qtd) || qtd < 1 || Math.floor(qtd) !== qtd) {
        throw new Error(rotulo + ': quantidade da peça inválida.');
      }
      return { largura: Math.round(larg), altura: Math.round(alt), quantidade: qtd,
               tipoFolha: texto_(peca.tipoFolha), forma: texto_(peca.forma),
               ferragens: peca.ferragens || [], furos: peca.furos || [],
               recortes: peca.recortes || [], observacao: texto_(peca.observacao) };
    });
  }
  var vaoL = itemBruto.vao && Number(itemBruto.vao.largura) > 0 ? Number(itemBruto.vao.largura) : largura;
  var vaoA = itemBruto.vao && Number(itemBruto.vao.altura) > 0 ? Number(itemBruto.vao.altura) : altura;
  var padrao = DESCONTOS_PADRAO_[texto_(itemBruto.produto)] || {};
  function d(chave, def) {
    if (itemBruto.descontos && itemBruto.descontos[chave] != null) return Number(itemBruto.descontos[chave]);
    return padrao[chave] != null ? padrao[chave] : def;
  }
  function peca(larg, alt, tipoFolha) {
    return { largura: Math.round(larg), altura: Math.round(alt), quantidade: 1,
             tipoFolha: tipoFolha || '', ferragens: [], furos: [], recortes: [] };
  }
  var prod = texto_(itemBruto.produto);
  if (prod === 'janela-4f') {
    var larg4 = (vaoL + d('transpasse', 0)) / 4;
    return [peca(larg4, vaoA - d('descontoAlturaFixo', 60), 'fixo'),
            peca(larg4, vaoA - d('descontoAlturaMovel', 20), 'movel'),
            peca(larg4, vaoA - d('descontoAlturaMovel', 20), 'movel'),
            peca(larg4, vaoA - d('descontoAlturaFixo', 60), 'fixo')];
  }
  if (prod === 'light-holder') {
    var lateral = (vaoL + d('transpasse', 30) + 120) / 3;
    var altLH = vaoA - d('descontoAltura', 60);
    return [peca(lateral, altLH, 'movel'), peca(lateral - 120, altLH, 'fixo'),
            peca(lateral, altLH, 'movel')];
  }
  if (prod === 'janela' || prod === 'janela-2f' || prod === 'box') {
    var soma = vaoL + d('transpasse', 0), dif = d('diferencaLargura', 50);
    return [peca((soma + dif) / 2, vaoA - d('descontoAlturaMovel', 20), 'movel'),
            peca((soma - dif) / 2, vaoA - d('descontoAlturaFixo', 60), 'fixo')];
  }
  if (prod === 'porta-correr' || prod === 'box-pia') {
    var largFolha = (vaoL - d('descontoLargura', 0) + d('transpasse', 0)) / 2;
    var altFolha = vaoA - d('descontoAltura', 0);
    return [peca(largFolha, altFolha, 'movel'), peca(largFolha, altFolha, 'movel')];
  }
  if (prod === 'porta-correr-1f') {
    var acrescimo = itemBruto.padrao ? 0 : d('acrescimo', 50);
    return [peca(vaoL + acrescimo, vaoA + acrescimo, 'movel')];
  }
  var descA = itemBruto.perfilU ? 25 : d('descontoAltura', 0);
  var descL = itemBruto.perfilU ? 25 : d('descontoLargura', 0);
  return [peca(vaoL - descL, vaoA - descA, '')];
}

// Metragem faturável: dimensão de cada peça arredondada para cima
// ao múltiplo de 50mm (regra das folhas reais).
function metragemPecas_(pecas) {
  function teto50(mm) { return Math.ceil(mm / 50) * 50; }
  // Arredondamento por peça (3 casas; nos ,0005, para o par).
  function arred3(v) {
    var escalado = v * 1000, piso = Math.floor(escalado), resto = escalado - piso;
    var r = resto > 0.500001 ? piso + 1
      : resto < 0.499999 ? piso : (piso % 2 === 0 ? piso : piso + 1);
    return r / 1000;
  }
  var soma = 0;
  (pecas || []).forEach(function (p) {
    soma += arred3((teto50(p.largura) / 1000) * (teto50(p.altura) / 1000) * (Number(p.quantidade) || 1));
  });
  return Math.round(soma * 1000) / 1000;
}

function precificarCodificadas_(contexto, itemBruto, rotulo) {
  var catalogo = contexto.ferragens.filter(function (f) { return f.produto === 'codificada'; });
  if (!catalogo.length) catalogo = catalogoCodificadoPadrao_();
  var linhas = [], avulsos = [], total = 0;
  function buscar(codigo) {
    var alvo = texto_(codigo).toUpperCase();
    for (var i = 0; i < catalogo.length; i++) {
      if (texto_(catalogo[i].codigo || catalogo[i].id).toUpperCase() === alvo) return catalogo[i];
    }
    return null;
  }
  function processar(lista, destino, exigeCatalogo) {
    (lista || []).forEach(function (linha) {
      if (!linha) return;
      var qtd = Number(linha.quantidade != null ? linha.quantidade : (linha.qtd != null ? linha.qtd : 1));
      if (!isFinite(qtd) || qtd <= 0) throw new Error(rotulo + ': quantidade inválida em item codificado.');
      var cat = linha.codigo ? buscar(linha.codigo) : null;
      if (linha.codigo && !cat && exigeCatalogo) {
        throw new Error(rotulo + ': código de ferragem não encontrado: ' + linha.codigo);
      }
      var unit = cat ? (Number(cat.preco) || 0) : (Number(linha.precoUnitario) || 0);
      var registro = {
        codigo: cat ? texto_(cat.codigo || cat.id) : texto_(linha.codigo),
        descricao: cat ? texto_(cat.descricao || cat.nome) : texto_(linha.descricao),
        categoria: cat ? texto_(cat.categoria) : texto_(linha.categoria),
        cor: cat ? texto_(cat.cor) : texto_(linha.cor),
        unidade: cat ? (texto_(cat.unidade) || 'UN') : (texto_(linha.unidade) || 'UN'),
        tamanho: linha.tamanho != null ? linha.tamanho : 0,
        m2: Number(linha.m2) || 0,
        quantidade: qtd,
        precoUnitario: arredondar_(unit, 2),
        total: arredondar_(unit * qtd, 2),
        posicao: texto_(linha.posicao)
      };
      destino.push(registro);
      total += registro.total;
    });
  }
  processar(itemBruto.ferragensCodificadas, linhas, true);
  (itemBruto.pecas || []).forEach(function (peca) {
    processar((peca.ferragens || []).map(function (f) {
      return { codigo: f.codigo,
               quantidade: (Number(f.quantidade) || 1) * (Number(peca.quantidade) || 1),
               posicao: f.posicao || '' };
    }), linhas, true);
  });
  processar(itemBruto.itensAvulsos, avulsos, false);
  return { linhas: linhas, avulsos: avulsos, total: arredondar_(total, 2) };
}

/** Valida um item recebido e devolve o item calculado (com custo interno). */
function calcularItem_(contexto, itemBruto, indice) {
  var rotulo = 'Item ' + (indice + 1);
  if (!itemBruto || typeof itemBruto !== 'object') {
    throw new Error(rotulo + ': dados do item inválidos.');
  }
  var precos = contexto.precos;

  var produtoId = texto_(itemBruto.produto);
  var produto = buscarProduto_(contexto, produtoId);
  if (!produto) throw new Error(rotulo + ': produto desconhecido "' + produtoId + '".');

  var tipo = texto_(itemBruto.tipo);
  if (!precos.m2[tipo]) throw new Error(rotulo + ': tipo de vidro inválido "' + tipo + '".');

  var espessura = Number(itemBruto.espessura);
  if (!isFinite(espessura) || precos.m2[tipo][String(espessura)] === undefined) {
    throw new Error(rotulo + ': espessura inválida "' + itemBruto.espessura + '" para o tipo ' + tipo + '.');
  }

  var cor = texto_(itemBruto.cor) || 'incolor';
  if (precos.multiplicadorCor[cor] === undefined) {
    throw new Error(rotulo + ': cor inválida "' + cor + '".');
  }

  var acabamento = texto_(itemBruto.acabamento) || 'nenhum';
  if (precos.acabamentoMetro[acabamento] === undefined) {
    throw new Error(rotulo + ': acabamento inválido "' + acabamento + '".');
  }

  var largura = numeroObrigatorio_(itemBruto.largura, rotulo + ': largura (mm)');
  var altura = numeroObrigatorio_(itemBruto.altura, rotulo + ': altura (mm)');
  var limites = produto.limites;
  if (largura < limites.largura.min || largura > limites.largura.max) {
    throw new Error(rotulo + ' (' + produto.nome + '): largura deve estar entre ' +
      limites.largura.min + 'mm e ' + limites.largura.max + 'mm (informado: ' + largura + 'mm).');
  }
  if (altura < limites.altura.min || altura > limites.altura.max) {
    throw new Error(rotulo + ' (' + produto.nome + '): altura deve estar entre ' +
      limites.altura.min + 'mm e ' + limites.altura.max + 'mm (informado: ' + altura + 'mm).');
  }

  var quantidade = inteiroObrigatorio_(itemBruto.quantidade, rotulo + ': quantidade');
  if (quantidade < 1 || quantidade > 1000) {
    throw new Error(rotulo + ': quantidade deve estar entre 1 e 1000.');
  }

  var furos = itemBruto.furos === undefined || itemBruto.furos === null || itemBruto.furos === ''
    ? 0
    : inteiroObrigatorio_(itemBruto.furos, rotulo + ': número de furos');
  if (furos < 0 || furos > 100) {
    throw new Error(rotulo + ': número de furos deve estar entre 0 e 100.');
  }

  var ferragemId = texto_(itemBruto.ferragemId) || 'nenhuma';
  var precoFerragem = 0;
  if (ferragemId !== 'nenhuma') {
    var ferragem = buscarFerragem_(contexto, produtoId, ferragemId);
    if (!ferragem) {
      throw new Error(rotulo + ': ferragem "' + ferragemId + '" não existe para o produto ' + produto.nome + '.');
    }
    precoFerragem = Number(ferragem.preco) || 0;
  } else {
    var nenhuma = buscarFerragem_(contexto, produtoId, 'nenhuma');
    precoFerragem = nenhuma ? (Number(nenhuma.preco) || 0) : 0;
  }

  var instalacao = paraBooleano_(itemBruto.instalacao, false);

  // --- Fórmula (por conjunto; metragem = soma das peças reais) ---
  var pecas = gerarPecas_(itemBruto, largura, altura, rotulo);
  var areaReal = 0, perimetro = 0, numPecas = 0, furosPecas = 0;
  pecas.forEach(function (peca) {
    areaReal += (peca.largura / 1000) * (peca.altura / 1000) * peca.quantidade;
    perimetro += 2 * (peca.largura + peca.altura) / 1000 * peca.quantidade;
    numPecas += peca.quantidade;
    (peca.furos || []).forEach(function (f) { furosPecas += Number(f.quantidade) || 2; });
  });
  if (furosPecas > 0 && !itemBruto.furos) furos = furosPecas;
  var metragemUnit = metragemPecas_(pecas);
  var areaCobrada = Math.max(metragemUnit, Number(precos.areaMinimaM2 || 0) * Math.max(numPecas, 1));
  var precoM2 = Number(precos.m2[tipo][String(espessura)]) * Number(precos.multiplicadorCor[cor]);
  var subtotalVidro = areaCobrada * precoM2;
  var valorAcabamento = perimetro * Number(precos.acabamentoMetro[acabamento]) +
    furos * Number(precos.precoFuro);
  var codificadas = precificarCodificadas_(contexto, itemBruto, rotulo);
  var valorFerragens = precoFerragem + codificadas.total;
  var valorInstalacao = instalacao
    ? Number(precos.instalacao.base) + Number(precos.instalacao.porM2) * areaCobrada
    : 0;
  var totalPeca = subtotalVidro + valorAcabamento + valorFerragens + valorInstalacao;
  var custoPeca = Number(precos.custo.vidroEAcabamento) * (subtotalVidro + valorAcabamento) +
    Number(precos.custo.ferragens) * valorFerragens +
    Number(precos.custo.instalacao) * valorInstalacao;

  return {
    id: texto_(itemBruto.id) || Utilities.getUuid(),
    produto: produtoId,
    tipo: tipo,
    espessura: espessura,
    cor: cor,
    acabamento: acabamento,
    furos: furos,
    ferragemId: ferragemId,
    instalacao: instalacao,
    largura: largura,
    altura: altura,
    vao: itemBruto.vao && Number(itemBruto.vao.largura) > 0
      ? { largura: Number(itemBruto.vao.largura), altura: Number(itemBruto.vao.altura) }
      : { largura: largura, altura: altura },
    pecas: pecas,
    padrao: !!itemBruto.padrao,
    semRoldanas: !!itemBruto.semRoldanas,
    perfilU: !!itemBruto.perfilU,
    projeto: itemBruto.projeto || null,
    ferragensCodificadas: codificadas.linhas,
    itensAvulsos: codificadas.avulsos,
    metragem: arredondar_(metragemUnit * quantidade, 3),
    numPecas: numPecas * quantidade,
    quantidade: quantidade,
    obs: texto_(itemBruto.obs),
    // Campos calculados no servidor. As áreas são por peça; os valores
    // monetários (subtotalVidro, valorAcabamento, valorFerragens,
    // valorInstalacao, total e custo) já estão multiplicados pela
    // quantidade, de modo que os componentes somam o total do item.
    areaReal: arredondar_(areaReal, 4),
    areaCobrada: arredondar_(areaCobrada, 4),
    precoM2: arredondar_(precoM2, 2),
    subtotalVidro: arredondar_(subtotalVidro * quantidade, 2),
    valorAcabamento: arredondar_(valorAcabamento * quantidade, 2),
    valorFerragens: arredondar_(valorFerragens * quantidade, 2),
    valorInstalacao: arredondar_(valorInstalacao * quantidade, 2),
    total: arredondar_(totalPeca * quantidade, 2),
    custo: arredondar_(custoPeca * quantidade, 2)
  };
}

/** Recalcula itens e totais do pedido a partir da tabela vigente. */
function recalcularPedido_(contexto, pedido) {
  if (!Array.isArray(pedido.itens) || pedido.itens.length === 0) {
    throw new Error('O pedido precisa de ao menos um item.');
  }
  if (pedido.itens.length > 100) {
    throw new Error('O pedido excede o limite de 100 itens.');
  }
  var itensCalculados = [];
  var subtotal = 0;
  var custoTotal = 0;
  var m2Total = 0;
  for (var i = 0; i < pedido.itens.length; i++) {
    var item = calcularItem_(contexto, pedido.itens[i], i);
    itensCalculados.push(item);
    subtotal += item.total;
    custoTotal += item.custo;
    m2Total += Number(item.metragem) || 0;
  }
  pedido.itens = itensCalculados;
  pedido.subtotal = arredondar_(subtotal, 2);
  pedido.descontoPct = arredondar_(Number(pedido.descontoPct) || 0, 2);
  pedido.descontoValor = arredondar_(pedido.subtotal * pedido.descontoPct / 100, 2);
  pedido.total = arredondar_(pedido.subtotal - pedido.descontoValor, 2);
  pedido.custoTotal = arredondar_(custoTotal, 2);
  pedido.m2Total = arredondar_(m2Total, 3);
  return pedido;
}

function validarDesconto_(descontoPct, perfil) {
  var desconto = Number(descontoPct);
  if (!isFinite(desconto) || desconto < 0) {
    throw new Error('Desconto inválido: informe um percentual maior ou igual a zero.');
  }
  var maximo = perfil ? (DESCONTO_MAXIMO_PCT[perfil] || 0) : 0;
  if (desconto > maximo) {
    throw new Error('Desconto de ' + desconto + '% acima do máximo permitido' +
      (perfil ? ' para o perfil ' + perfil : ' para pedidos pelo site') +
      ' (' + maximo + '%).');
  }
  return arredondar_(desconto, 2);
}

// ---------------------------------------------------------------------------
// Pedidos
// ---------------------------------------------------------------------------

function validarClientePedido_(clienteBruto) {
  if (!clienteBruto || typeof clienteBruto !== 'object') {
    throw new Error('Informe os dados do cliente.');
  }
  var cliente = {
    nome: texto_(clienteBruto.nome),
    telefone: texto_(clienteBruto.telefone),
    email: texto_(clienteBruto.email).toLowerCase(),
    endereco: texto_(clienteBruto.endereco),
    codigo: texto_(clienteBruto.codigo), cpfCnpj: texto_(clienteBruto.cpfCnpj),
    rgIe: texto_(clienteBruto.rgIe), bairro: texto_(clienteBruto.bairro),
    cidade: texto_(clienteBruto.cidade), cep: texto_(clienteBruto.cep),
    rota: texto_(clienteBruto.rota), uf: texto_(clienteBruto.uf),
    celular: texto_(clienteBruto.celular)
  };
  if (!cliente.nome) throw new Error('Informe o nome do cliente.');
  if (somenteDigitos_(cliente.telefone).length < 8) {
    throw new Error('Informe um telefone válido do cliente (com DDD).');
  }
  if (cliente.email && !emailValido_(cliente.email)) {
    throw new Error('E-mail do cliente inválido: "' + cliente.email + '".');
  }
  return cliente;
}

function financeiroPadrao_() {
  return { entrada: 0, formaPagamento: '', formaCondicao: '', parcelas: [] };
}

function validarFinanceiro_(financeiroBruto) {
  if (!financeiroBruto || typeof financeiroBruto !== 'object') {
    return financeiroPadrao_();
  }
  var entrada = financeiroBruto.entrada === undefined || financeiroBruto.entrada === null || financeiroBruto.entrada === ''
    ? 0
    : numeroObrigatorio_(financeiroBruto.entrada, 'Valor de entrada');
  if (entrada < 0) throw new Error('O valor de entrada não pode ser negativo.');

  var parcelasBrutas = Array.isArray(financeiroBruto.parcelas) ? financeiroBruto.parcelas : [];
  if (parcelasBrutas.length > 60) throw new Error('Número de parcelas excede o limite de 60.');
  var parcelas = [];
  for (var i = 0; i < parcelasBrutas.length; i++) {
    var bruta = parcelasBrutas[i] || {};
    var valor = numeroObrigatorio_(bruta.valor, 'Valor da parcela ' + (i + 1));
    if (valor <= 0) throw new Error('O valor da parcela ' + (i + 1) + ' deve ser maior que zero.');
    var vencimento = normalizarData_(bruta.vencimento, 'Vencimento da parcela ' + (i + 1), true);
    var pagoEm = normalizarData_(bruta.pagoEm, 'Data de pagamento da parcela ' + (i + 1), false);
    parcelas.push({
      numero: inteiroPositivo_(bruta.numero, i + 1),
      valor: arredondar_(valor, 2),
      vencimento: vencimento,
      pagoEm: pagoEm,
      forma: texto_(bruta.forma)
    });
  }
  parcelas.sort(function (a, b) { return a.numero - b.numero; });

  return {
    entrada: arredondar_(entrada, 2),
    formaPagamento: texto_(financeiroBruto.formaPagamento),
    formaCondicao: texto_(financeiroBruto.formaCondicao || financeiroBruto.formaPagamento),
    parcelas: parcelas
  };
}

/** Próximo número VD-AAAA-0001 do ano. Deve rodar dentro do LockService. */
function gerarNumeroPedido_() {
  var ano = new Date().getFullYear();
  var prefixo = 'VD-' + ano + '-';
  var maior = 0;
  var registros = lerRegistros_('Pedidos');
  for (var i = 0; i < registros.length; i++) {
    var numero = String(registros[i].numero || '');
    if (numero.indexOf(prefixo) === 0) {
      var sequencial = parseInt(numero.substring(prefixo.length), 10);
      if (isFinite(sequencial) && sequencial > maior) maior = sequencial;
    }
  }
  var proximo = String(maior + 1);
  while (proximo.length < 4) proximo = '0' + proximo;
  return prefixo + proximo;
}

function lerPedidos_() {
  return lerEntidades_('Pedidos').map(function (pedido) {
    return normalizarPedido_(semLinha_(pedido));
  });
}

/** Garante os campos do modelo mesmo em pedidos antigos/editados à mão. */
function normalizarPedido_(pedido) {
  pedido.cliente = pedido.cliente || { nome: '', telefone: '', email: '', endereco: '' };
  pedido.itens = Array.isArray(pedido.itens) ? pedido.itens : [];
  pedido.historico = Array.isArray(pedido.historico) ? pedido.historico : [];
  pedido.financeiro = pedido.financeiro || financeiroPadrao_();
  if (!Array.isArray(pedido.financeiro.parcelas)) pedido.financeiro.parcelas = [];
  pedido.vendedor = texto_(pedido.vendedor);
  pedido.status = texto_(pedido.status) || 'Novo';
  pedido.subtotal = Number(pedido.subtotal) || 0;
  pedido.descontoPct = Number(pedido.descontoPct) || 0;
  pedido.descontoValor = Number(pedido.descontoValor) || 0;
  pedido.total = Number(pedido.total) || 0;
  pedido.custoTotal = Number(pedido.custoTotal) || 0;
  pedido.prazoEntrega = texto_(pedido.prazoEntrega);
  pedido.aprovadoEm = texto_(pedido.aprovadoEm);
  pedido.entregueEm = texto_(pedido.entregueEm);
  pedido.motivoCancelamento = texto_(pedido.motivoCancelamento);
  pedido.retrabalhoItens = Number(pedido.retrabalhoItens) || 0;
  pedido.itensProduzidos = Number(pedido.itensProduzidos) || 0;
  return pedido;
}

function buscarPedido_(numero) {
  var pedidos = lerPedidos_();
  for (var i = 0; i < pedidos.length; i++) {
    if (pedidos[i].numero === numero) return pedidos[i];
  }
  return null;
}

/** Grava o pedido e sincroniza as abas ItensPedido e Financeiro. */
function gravarPedido_(pedido) {
  pedido.atualizadoEm = agoraISO_();
  gravarPorChave_('Pedidos', 'numero', pedido.numero, {
    numero: pedido.numero,
    status: pedido.status,
    clienteNome: pedido.cliente.nome,
    telefone: pedido.cliente.telefone,
    vendedor: pedido.vendedor,
    criadoEm: pedido.criadoEm,
    atualizadoEm: pedido.atualizadoEm,
    total: pedido.total,
    json: JSON.stringify(pedido)
  });

  // Itens: uma linha por item, com json completo.
  excluirRegistrosPorValor_('ItensPedido', 'numero', pedido.numero);
  for (var i = 0; i < pedido.itens.length; i++) {
    var item = pedido.itens[i];
    inserirRegistro_('ItensPedido', {
      numero: pedido.numero,
      itemId: item.id,
      produto: item.produto,
      quantidade: item.quantidade,
      total: item.total,
      json: JSON.stringify(item)
    });
  }

  gravarFinanceiro_(pedido.numero, pedido.financeiro);
}

function gravarFinanceiro_(numero, financeiro) {
  gravarPorChave_('Financeiro', 'numero', numero, {
    numero: numero,
    entrada: Number(financeiro.entrada) || 0,
    formaPagamento: texto_(financeiro.formaPagamento),
    atualizadoEm: agoraISO_(),
    json: JSON.stringify(financeiro)
  });
}

/** Acrescenta ao histórico do pedido (array) e devolve a entrada criada. */
function adicionarHistorico_(pedido, usuarioNome, acao, detalhe) {
  var entrada = {
    em: agoraISO_(),
    usuario: usuarioNome || 'sistema',
    acao: acao,
    detalhe: detalhe || ''
  };
  pedido.historico.push(entrada);
  return entrada;
}

function registrarHistoricoPlanilha_(numero, entrada) {
  inserirRegistro_('Historico', {
    numero: numero,
    em: entrada.em,
    usuario: entrada.usuario,
    acao: entrada.acao,
    detalhe: entrada.detalhe
  });
}

/** Remove custos (e, opcionalmente, dados internos) de uma cópia do pedido. */
function pedidoParaExibicao_(pedido, usuario, publico) {
  var copia = clonar_(pedido);
  if (publico || !podeVerCustos_(usuario)) {
    delete copia.custoTotal;
    for (var i = 0; i < copia.itens.length; i++) {
      delete copia.itens[i].custo;
    }
  }
  if (publico) {
    // Acompanhamento do cliente: sem histórico interno nem vendedor.
    delete copia.historico;
    delete copia.vendedor;
    delete copia.retrabalhoItens;
    delete copia.itensProduzidos;
  }
  return copia;
}

/** Cadastra/atualiza o cliente na aba Clientes a partir de um pedido. */
function sincronizarClienteDoPedido_(clientePedido) {
  var telefone = telefoneComparavel_(clientePedido.telefone);
  var clientes = lerEntidades_('Clientes');
  var existente = null;
  for (var i = 0; i < clientes.length; i++) {
    if (telefone && telefoneComparavel_(clientes[i].telefone) === telefone) {
      existente = clientes[i];
      break;
    }
  }
  var cliente = {
    id: existente ? existente.id : Utilities.getUuid(),
    nome: clientePedido.nome,
    telefone: clientePedido.telefone,
    email: clientePedido.email || (existente ? texto_(existente.email) : ''),
    endereco: clientePedido.endereco || (existente ? texto_(existente.endereco) : ''),
    obs: existente ? texto_(existente.obs) : ''
  };
  gravarCliente_(cliente);
  return cliente;
}

function gravarCliente_(cliente) {
  gravarPorChave_('Clientes', 'id', cliente.id, {
    id: cliente.id,
    nome: cliente.nome,
    telefone: cliente.telefone,
    email: cliente.email,
    atualizadoEm: agoraISO_(),
    json: JSON.stringify(cliente)
  });
}

function acaoCriarPedido_(token, dados) {
  // Com token válido, o pedido é interno (vendedor/administrador) e o
  // desconto segue o limite do perfil; sem token, é pedido público do
  // cliente, sempre com desconto zero.
  var usuario = token ? exigirLogin_(token) : null;
  if (usuario) {
    exigirPerfil_(usuario, ['administrador', 'vendedor'],
      'Somente vendedor ou administrador pode criar pedidos internamente.');
  }

  var cliente = validarClientePedido_(dados.cliente);
  if (!Array.isArray(dados.itens) || dados.itens.length === 0) {
    throw new Error('Informe ao menos um item do pedido.');
  }
  var descontoPct = validarDesconto_(
    dados.descontoPct === undefined ? 0 : dados.descontoPct,
    usuario ? usuario.perfil : null);

  var status = 'Novo';
  if (usuario && dados.status !== undefined) {
    status = texto_(dados.status);
    if (STATUS_PEDIDO.indexOf(status) === -1) {
      throw new Error('Status inválido: "' + status + '".');
    }
    if (status === 'Cancelado') {
      throw new Error('Um pedido novo não pode nascer cancelado.');
    }
  }

  var agora = agoraISO_();
  var pedido = {
    numero: gerarNumeroPedido_(), // dentro do LockService (ver doPost)
    criadoEm: agora,
    atualizadoEm: agora,
    status: status,
    cliente: cliente,
    projeto: dados.projeto || (dados.itens[0] && dados.itens[0].projeto) || {},
    vendedor: usuario
      ? (usuario.perfil === 'administrador' && texto_(dados.vendedor)
          ? texto_(dados.vendedor)
          : usuario.nome)
      : '',
    itens: dados.itens,
    subtotal: 0,
    descontoPct: descontoPct,
    descontoValor: 0,
    total: 0,
    custoTotal: 0,
    prazoEntrega: usuario
      ? normalizarData_(dados.prazoEntrega, 'Prazo de entrega', false)
      : '',
    aprovadoEm: '',
    entregueEm: '',
    motivoCancelamento: '',
    historico: [],
    financeiro: usuario && dados.financeiro
      ? validarFinanceiro_(dados.financeiro)
      : financeiroPadrao_(),
    retrabalhoItens: 0,
    itensProduzidos: 0
  };

  if (STATUS_FATURAVEIS.indexOf(status) !== -1) pedido.aprovadoEm = agora;
  if (status === 'Entregue') pedido.entregueEm = agora;

  // Recálculo completo no servidor; valores do cliente são ignorados.
  recalcularPedido_(contextoCalculo_(), pedido);
  if ((status === 'Em produção' || status === 'Pronto') && pedido.itensProduzidos === 0) {
    pedido.itensProduzidos = somarQuantidades_(pedido.itens);
  }

  var entrada = adicionarHistorico_(pedido,
    usuario ? usuario.nome : 'cliente (site)',
    'Pedido criado',
    'Status inicial: ' + status + '. Total: R$ ' + pedido.total.toFixed(2) + '.');

  gravarPedido_(pedido);
  registrarHistoricoPlanilha_(pedido.numero, entrada);
  sincronizarClienteDoPedido_(cliente);

  return {
    numero: pedido.numero,
    total: pedido.total,
    status: pedido.status,
    criadoEm: pedido.criadoEm
  };
}

function somarQuantidades_(itens) {
  var soma = 0;
  for (var i = 0; i < itens.length; i++) {
    soma += Number(itens[i].quantidade) || 0;
  }
  return soma;
}

function acaoAcompanharPedido_(dados) {
  var numero = texto_(dados.numero).toUpperCase();
  var telefone = telefoneComparavel_(dados.telefone);
  if (!numero || !telefone) {
    throw new Error('Informe o número do pedido e o telefone cadastrado.');
  }
  var pedido = buscarPedido_(numero);
  // Mesma mensagem para número inexistente e telefone divergente.
  if (!pedido || telefoneComparavel_(pedido.cliente.telefone) !== telefone) {
    throw new Error('Pedido não encontrado para o número e telefone informados.');
  }
  return pedidoParaExibicao_(pedido, null, true);
}

function acaoListarPedidos_(usuario, dados) {
  var filtros = (dados.filtros && typeof dados.filtros === 'object') ? dados.filtros : dados;
  var pedidos = lerPedidos_();

  var statusFiltro = filtros.status;
  var vendedorFiltro = texto_(filtros.vendedor).toLowerCase();
  var telefoneFiltro = telefoneComparavel_(filtros.telefone);
  var busca = texto_(filtros.busca).toLowerCase();
  var inicio = filtros.inicio ? parseData_(filtros.inicio) : null;
  var fim = filtros.fim ? parseData_(filtros.fim) : null;
  if (filtros.inicio && !inicio) throw new Error('Data inicial do filtro inválida.');
  if (filtros.fim && !fim) throw new Error('Data final do filtro inválida.');

  var filtrados = pedidos.filter(function (pedido) {
    if (statusFiltro !== undefined && statusFiltro !== null && statusFiltro !== '') {
      var listaStatus = Array.isArray(statusFiltro) ? statusFiltro : [statusFiltro];
      if (listaStatus.indexOf(pedido.status) === -1) return false;
    }
    if (vendedorFiltro && pedido.vendedor.toLowerCase() !== vendedorFiltro) return false;
    if (telefoneFiltro && telefoneComparavel_(pedido.cliente.telefone) !== telefoneFiltro) return false;
    if (busca) {
      var textoBusca = (pedido.numero + ' ' + pedido.cliente.nome + ' ' +
        pedido.cliente.telefone + ' ' + pedido.cliente.email).toLowerCase();
      if (textoBusca.indexOf(busca) === -1) return false;
    }
    var criado = parseData_(pedido.criadoEm);
    if (inicio && (!criado || criado.getTime() < inicio.getTime())) return false;
    if (fim && (!criado || criado.getTime() > fim.getTime())) return false;
    return true;
  });

  filtrados.sort(function (a, b) {
    return String(b.criadoEm).localeCompare(String(a.criadoEm));
  });

  var limite = inteiroPositivo_(filtros.limite, 0);
  var deslocamento = inteiroPositivo_(filtros.offset, 0);
  if (deslocamento > 0) filtrados = filtrados.slice(deslocamento);
  if (limite > 0) filtrados = filtrados.slice(0, limite);

  return filtrados.map(function (pedido) {
    return pedidoParaExibicao_(pedido, usuario, false);
  });
}

function acaoAtualizarPedido_(usuario, dados) {
  var numero = texto_(dados.numero).toUpperCase();
  var mudancas = dados.mudancas;
  if (!numero) throw new Error('Informe o número do pedido.');
  if (!mudancas || typeof mudancas !== 'object' || Object.keys(mudancas).length === 0) {
    throw new Error('Informe as mudanças do pedido.');
  }

  var pedido = buscarPedido_(numero);
  if (!pedido) throw new Error('Pedido "' + numero + '" não encontrado.');

  // --- Permissões por perfil ---
  var chaves = Object.keys(mudancas);
  if (usuario.perfil === 'producao') {
    for (var i = 0; i < chaves.length; i++) {
      if (['status', 'retrabalhoItens'].indexOf(chaves[i]) === -1) {
        throw new Error('O perfil producao só pode alterar status (Em produção/Pronto) e retrabalho.');
      }
    }
    if (mudancas.status !== undefined &&
        ['Em produção', 'Pronto'].indexOf(texto_(mudancas.status)) === -1) {
      throw new Error('O perfil producao só pode mudar o status para "Em produção" ou "Pronto".');
    }
  }
  if (usuario.perfil === 'instalador') {
    for (var j = 0; j < chaves.length; j++) {
      if (chaves[j] !== 'status') {
        throw new Error('O perfil instalador só pode alterar o status para "Em instalação" ou "Entregue".');
      }
    }
    if (mudancas.status !== undefined &&
        ['Em instalação', 'Entregue'].indexOf(texto_(mudancas.status)) === -1) {
      throw new Error('O perfil instalador só pode mudar o status para "Em instalação" ou "Entregue".');
    }
  }

  var detalhes = [];
  var statusAnterior = pedido.status;
  var precisaRecalcular = false;

  // --- Itens / cliente / vendedor / prazo / retrabalho ---
  if (mudancas.itens !== undefined) {
    if (!Array.isArray(mudancas.itens) || mudancas.itens.length === 0) {
      throw new Error('Informe ao menos um item do pedido.');
    }
    pedido.itens = mudancas.itens;
    precisaRecalcular = true;
    detalhes.push('Itens atualizados (' + mudancas.itens.length + ' item(ns))');
  }
  if (mudancas.cliente !== undefined) {
    var clienteMesclado = {};
    ['nome','telefone','email','endereco','codigo','cpfCnpj','rgIe','bairro','cidade','cep','rota','uf','celular']
      .forEach(function (campo) {
        clienteMesclado[campo] = mudancas.cliente[campo] !== undefined
          ? mudancas.cliente[campo] : pedido.cliente[campo];
      });
    pedido.cliente = validarClientePedido_(clienteMesclado);
    detalhes.push('Dados do cliente atualizados');
  }
  if (mudancas.projeto !== undefined) {
    pedido.projeto = mudancas.projeto || {};
    detalhes.push('Projeto atualizado');
  }
  if (mudancas.vendedor !== undefined) {
    pedido.vendedor = texto_(mudancas.vendedor);
    detalhes.push('Vendedor: ' + (pedido.vendedor || '(sem vendedor)'));
  }
  if (mudancas.prazoEntrega !== undefined) {
    pedido.prazoEntrega = normalizarData_(mudancas.prazoEntrega, 'Prazo de entrega', false);
    detalhes.push('Prazo de entrega: ' + (pedido.prazoEntrega || '(removido)'));
  }
  if (mudancas.retrabalhoItens !== undefined) {
    var retrabalho = inteiroObrigatorio_(mudancas.retrabalhoItens, 'Itens de retrabalho');
    if (retrabalho < 0) throw new Error('Itens de retrabalho não pode ser negativo.');
    pedido.retrabalhoItens = retrabalho;
    detalhes.push('Retrabalho: ' + retrabalho + ' item(ns)');
  }
  if (mudancas.motivoCancelamento !== undefined) {
    pedido.motivoCancelamento = texto_(mudancas.motivoCancelamento);
  }

  // --- Desconto (validado pelo perfil somente quando alterado) ---
  if (mudancas.descontoPct !== undefined) {
    var novoDesconto = Number(mudancas.descontoPct);
    if (!isFinite(novoDesconto) || novoDesconto < 0) {
      throw new Error('Desconto inválido: informe um percentual maior ou igual a zero.');
    }
    if (arredondar_(novoDesconto, 2) !== arredondar_(pedido.descontoPct, 2)) {
      pedido.descontoPct = validarDesconto_(novoDesconto, usuario.perfil);
      detalhes.push('Desconto: ' + pedido.descontoPct + '%');
    }
    precisaRecalcular = true;
  }

  if (precisaRecalcular) {
    // Recálculo no servidor com a tabela vigente.
    recalcularPedido_(contextoCalculo_(), pedido);
  }

  // --- Status e marcos de data ---
  var novoStatus = mudancas.status !== undefined ? texto_(mudancas.status) : pedido.status;
  if (STATUS_PEDIDO.indexOf(novoStatus) === -1) {
    throw new Error('Status inválido: "' + novoStatus + '".');
  }
  if (novoStatus === 'Cancelado' && !pedido.motivoCancelamento) {
    throw new Error('Informe o motivo do cancelamento (motivoCancelamento).');
  }

  var agora = agoraISO_();
  pedido.status = novoStatus;
  if (novoStatus === 'Aprovado' && !pedido.aprovadoEm) pedido.aprovadoEm = agora;
  if (novoStatus === 'Entregue') {
    if (!pedido.aprovadoEm) pedido.aprovadoEm = agora;
    if (!pedido.entregueEm) pedido.entregueEm = agora;
  }
  if ((novoStatus === 'Em produção' || novoStatus === 'Pronto') &&
      pedido.itensProduzidos === 0) {
    pedido.itensProduzidos = somarQuantidades_(pedido.itens);
  }
  if (novoStatus !== statusAnterior) {
    detalhes.unshift('Status: ' + statusAnterior + ' para ' + novoStatus);
  }
  if (novoStatus === 'Cancelado' && pedido.motivoCancelamento) {
    detalhes.push('Motivo do cancelamento: ' + pedido.motivoCancelamento);
  }
  if (detalhes.length === 0) detalhes.push('Pedido atualizado sem alterações relevantes');

  var entrada = adicionarHistorico_(pedido, usuario.nome, 'Pedido atualizado', detalhes.join('; ') + '.');
  gravarPedido_(pedido);
  registrarHistoricoPlanilha_(pedido.numero, entrada);

  if (novoStatus === 'Cancelado') {
    gravarPorChave_('Cancelamentos', 'numero', pedido.numero, {
      numero: pedido.numero,
      em: statusAnterior === 'Cancelado'
        ? (dataCancelamento_(pedido) || agora)
        : agora,
      usuario: usuario.nome,
      motivo: pedido.motivoCancelamento,
      total: pedido.total
    });
  }
  if (mudancas.cliente !== undefined) {
    sincronizarClienteDoPedido_(pedido.cliente);
  }

  return pedidoParaExibicao_(pedido, usuario, false);
}

/** Data em que o pedido entrou em Cancelado, segundo o histórico. */
function dataCancelamento_(pedido) {
  for (var i = 0; i < pedido.historico.length; i++) {
    var detalhe = String(pedido.historico[i].detalhe || '');
    if (detalhe.indexOf('para Cancelado') !== -1) {
      return pedido.historico[i].em;
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// Clientes (CRUD)
// ---------------------------------------------------------------------------

function acaoClientes_(usuario, dados) {
  var op = texto_(dados.op) || 'listar';

  if (op === 'listar') {
    var busca = texto_(dados.busca).toLowerCase();
    var clientes = lerEntidades_('Clientes').map(function (c) { return semLinha_(c); });
    if (busca) {
      clientes = clientes.filter(function (c) {
        return (String(c.nome) + ' ' + String(c.telefone) + ' ' + String(c.email))
          .toLowerCase().indexOf(busca) !== -1;
      });
    }
    clientes.sort(function (a, b) {
      return String(a.nome).localeCompare(String(b.nome));
    });
    return clientes;
  }

  if (op === 'salvar') {
    exigirPerfil_(usuario, ['administrador', 'vendedor'],
      'Somente administrador ou vendedor pode salvar clientes.');
    var bruto = dados.cliente || dados;
    var validado = validarClientePedido_(bruto);
    var cliente = {
      id: texto_(bruto.id) || Utilities.getUuid(),
      nome: validado.nome,
      telefone: validado.telefone,
      email: validado.email,
      endereco: validado.endereco,
      obs: texto_(bruto.obs)
    };
    gravarCliente_(cliente);
    return cliente;
  }

  if (op === 'excluir') {
    exigirPerfil_(usuario, ['administrador'],
      'Somente o administrador pode excluir clientes.');
    var idExcluir = texto_(dados.id || (dados.cliente && dados.cliente.id));
    if (!idExcluir) throw new Error('Informe o id do cliente a excluir.');
    if (excluirRegistrosPorValor_('Clientes', 'id', idExcluir) === 0) {
      throw new Error('Cliente não encontrado.');
    }
    return { excluido: true, id: idExcluir };
  }

  throw new Error('Operação de clientes desconhecida: "' + op + '". Use listar, salvar ou excluir.');
}

// ---------------------------------------------------------------------------
// Produtos e preços
// ---------------------------------------------------------------------------

function acaoProdutosPrecos_(usuario, dados) {
  var op = texto_(dados.op) || 'listar';

  if (op === 'listar') {
    return {
      precos: precosParaExibicao_(lerPrecos_(), usuario.perfil === 'administrador'),
      produtos: lerProdutos_(),
      ferragens: lerFerragens_()
    };
  }

  // Alterações de catálogo/preço são exclusivas do administrador.
  exigirPerfil_(usuario, ['administrador'],
    'Somente o administrador pode alterar produtos e preços.');

  if (op === 'salvarPrecos') {
    var precosBrutos = dados.precos || dados;
    var precosMesclados = mesclarProfundo_(
      normalizarChavesPrecos_(lerPrecos_()),
      normalizarChavesPrecos_(precosBrutos));
    validarPrecos_(precosMesclados);
    gravarPrecos_(precosMesclados);
    if (Array.isArray(dados.catalogoCodificado)) {
      excluirRegistrosPorValor_('Ferragens', 'produto', 'codificada');
      dados.catalogoCodificado.forEach(function (c) {
        if (!texto_(c.codigo)) throw new Error('Ferragem codificada sem código.');
        var precoCod = numeroObrigatorio_(c.preco, 'Preço de ' + c.codigo);
        if (precoCod < 0) throw new Error('Preço negativo: ' + c.codigo);
        gravarFerragem_({ id: texto_(c.codigo), produto: 'codificada',
          nome: texto_(c.descricao), preco: arredondar_(precoCod, 2), ativo: true,
          codigo: texto_(c.codigo), descricao: texto_(c.descricao),
          categoria: texto_(c.categoria), cor: texto_(c.cor),
          unidade: texto_(c.unidade) || 'UN', codigoDesenho: texto_(c.codigoDesenho) });
      });
    }
    return {
      precos: precosParaExibicao_(lerPrecos_(), true),
      produtos: lerProdutos_(),
      ferragens: lerFerragens_(),
      catalogoCodificado: lerFerragens_().filter(function (f) { return f.produto === 'codificada'; })
    };
  }

  if (op === 'salvarProduto') {
    var bruto = dados.produto || dados;
    var nome = texto_(bruto.nome);
    if (!nome) throw new Error('Informe o nome do produto.');
    var id = texto_(bruto.id) || gerarSlug_(nome);
    if (!id) throw new Error('Não foi possível gerar o id do produto a partir do nome.');

    var existente = buscarProduto_(contextoCalculo_(), id);
    var produto = {
      id: id,
      nome: nome,
      descricao: bruto.descricao !== undefined
        ? texto_(bruto.descricao)
        : (existente ? texto_(existente.descricao) : ''),
      ativo: bruto.ativo !== undefined
        ? paraBooleano_(bruto.ativo, true)
        : (existente ? existente.ativo : true),
      limites: normalizarLimites_(
        bruto.limites !== undefined ? bruto.limites : (existente ? existente.limites : null),
        id)
    };
    gravarProduto_(produto);

    // Opcional: substituir as ferragens deste produto na mesma chamada.
    if (Array.isArray(bruto.ferragens)) {
      excluirRegistrosPorValor_('Ferragens', 'produto', id);
      for (var i = 0; i < bruto.ferragens.length; i++) {
        var ferragemBruta = bruto.ferragens[i] || {};
        var nomeFerragem = texto_(ferragemBruta.nome);
        if (!nomeFerragem) throw new Error('Informe o nome de todas as ferragens do produto.');
        var precoFerragem = numeroObrigatorio_(ferragemBruta.preco, 'Preço da ferragem "' + nomeFerragem + '"');
        if (precoFerragem < 0) throw new Error('O preço da ferragem não pode ser negativo.');
        gravarFerragem_({
          id: texto_(ferragemBruta.id) || gerarSlug_(nomeFerragem),
          produto: id,
          nome: nomeFerragem,
          preco: arredondar_(precoFerragem, 2),
          ativo: ferragemBruta.ativo !== undefined ? paraBooleano_(ferragemBruta.ativo, true) : true
        });
      }
    }

    return {
      produto: produto,
      produtos: lerProdutos_(),
      ferragens: lerFerragens_()
    };
  }

  if (op === 'excluirProduto') {
    var idExcluir = texto_(dados.id || dados.produtoId || (dados.produto && dados.produto.id));
    if (!idExcluir) throw new Error('Informe o id do produto a excluir.');
    if (excluirRegistrosPorValor_('Produtos', 'id', idExcluir) === 0) {
      throw new Error('Produto não encontrado.');
    }
    excluirRegistrosPorValor_('Ferragens', 'produto', idExcluir);
    return { excluido: true, id: idExcluir, produtos: lerProdutos_(), ferragens: lerFerragens_() };
  }

  throw new Error('Operação de produtos/preços desconhecida: "' + op +
    '". Use listar, salvarPrecos, salvarProduto ou excluirProduto.');
}

// ---------------------------------------------------------------------------
// Estoque (CRUD)
// ---------------------------------------------------------------------------

function acaoEstoque_(usuario, dados) {
  var op = texto_(dados.op) || 'listar';

  if (op === 'listar') {
    var tipoFiltro = texto_(dados.tipo);
    var busca = texto_(dados.busca).toLowerCase();
    var itens = lerEntidades_('Estoque').map(function (item) {
      var copia = semLinha_(item);
      copia.quantidade = Number(copia.quantidade) || 0;
      copia.minimo = Number(copia.minimo) || 0;
      copia.estoqueBaixo = copia.quantidade <= copia.minimo;
      return copia;
    });
    if (tipoFiltro) {
      itens = itens.filter(function (item) { return item.tipo === tipoFiltro; });
    }
    if (busca) {
      itens = itens.filter(function (item) {
        return (String(item.nome) + ' ' + String(item.especificacao))
          .toLowerCase().indexOf(busca) !== -1;
      });
    }
    itens.sort(function (a, b) {
      return String(a.nome).localeCompare(String(b.nome));
    });
    return itens;
  }

  if (op === 'salvar') {
    exigirPerfil_(usuario, ['administrador', 'vendedor', 'producao'],
      'Seu perfil não pode movimentar o estoque.');
    var bruto = dados.item || dados.estoque || dados;
    var tipo = texto_(bruto.tipo);
    if (['chapa', 'ferragem'].indexOf(tipo) === -1) {
      throw new Error('Tipo de estoque inválido: use "chapa" ou "ferragem".');
    }
    var nome = texto_(bruto.nome);
    if (!nome) throw new Error('Informe o nome do item de estoque.');
    var quantidade = numeroObrigatorio_(bruto.quantidade, 'Quantidade em estoque');
    var minimo = bruto.minimo === undefined || bruto.minimo === null || bruto.minimo === ''
      ? 0
      : numeroObrigatorio_(bruto.minimo, 'Estoque mínimo');
    if (quantidade < 0) throw new Error('A quantidade em estoque não pode ser negativa.');
    if (minimo < 0) throw new Error('O estoque mínimo não pode ser negativo.');

    var itemEstoque = {
      id: texto_(bruto.id) || Utilities.getUuid(),
      tipo: tipo,
      nome: nome,
      especificacao: texto_(bruto.especificacao),
      quantidade: quantidade,
      unidade: texto_(bruto.unidade) || 'un',
      minimo: minimo
    };
    gravarPorChave_('Estoque', 'id', itemEstoque.id, {
      id: itemEstoque.id,
      tipo: itemEstoque.tipo,
      nome: itemEstoque.nome,
      quantidade: itemEstoque.quantidade,
      minimo: itemEstoque.minimo,
      atualizadoEm: agoraISO_(),
      json: JSON.stringify(itemEstoque)
    });
    itemEstoque.estoqueBaixo = itemEstoque.quantidade <= itemEstoque.minimo;
    return itemEstoque;
  }

  if (op === 'excluir') {
    exigirPerfil_(usuario, ['administrador'],
      'Somente o administrador pode excluir itens de estoque.');
    var idExcluir = texto_(dados.id || (dados.item && dados.item.id));
    if (!idExcluir) throw new Error('Informe o id do item de estoque a excluir.');
    if (excluirRegistrosPorValor_('Estoque', 'id', idExcluir) === 0) {
      throw new Error('Item de estoque não encontrado.');
    }
    return { excluido: true, id: idExcluir };
  }

  throw new Error('Operação de estoque desconhecida: "' + op + '". Use listar, salvar ou excluir.');
}

// ---------------------------------------------------------------------------
// Financeiro do pedido
// ---------------------------------------------------------------------------

function acaoFinanceiro_(usuario, dados) {
  exigirPerfil_(usuario, ['administrador', 'vendedor'],
    'Somente administrador ou vendedor pode acessar o financeiro.');
  var op = texto_(dados.op) || 'obter';
  var numero = texto_(dados.numero).toUpperCase();
  if (!numero) throw new Error('Informe o número do pedido.');

  var pedido = buscarPedido_(numero);
  if (!pedido) throw new Error('Pedido "' + numero + '" não encontrado.');

  if (op === 'obter') {
    var financeiro = clonar_(pedido.financeiro);
    financeiro.numero = numero;
    financeiro.totalPedido = pedido.total;
    return financeiro;
  }

  if (op === 'salvar') {
    pedido.financeiro = validarFinanceiro_(dados.financeiro || dados);
    var entrada = adicionarHistorico_(pedido, usuario.nome, 'Financeiro atualizado',
      'Entrada: R$ ' + pedido.financeiro.entrada.toFixed(2) +
      '; forma: ' + (pedido.financeiro.formaPagamento || '(não informada)') +
      '; parcelas: ' + pedido.financeiro.parcelas.length + '.');
    gravarPedido_(pedido);
    registrarHistoricoPlanilha_(pedido.numero, entrada);
    var salvo = clonar_(pedido.financeiro);
    salvo.numero = numero;
    salvo.totalPedido = pedido.total;
    return salvo;
  }

  throw new Error('Operação financeira desconhecida: "' + op + '". Use obter ou salvar.');
}

// ---------------------------------------------------------------------------
// Agenda de instalações (com verificação de conflito)
// ---------------------------------------------------------------------------

function acaoAgenda_(usuario, dados) {
  var op = texto_(dados.op) || 'listar';

  if (op === 'listar') {
    var itens = lerEntidades_('Agenda').map(function (item) { return semLinha_(item); });

    // Instalador só enxerga a própria agenda.
    if (usuario.perfil === 'instalador') {
      itens = itens.filter(function (item) {
        return ehAgendaDoInstalador_(item, usuario);
      });
    }
    var dataFiltro = texto_(dados.data);
    var inicioFiltro = texto_(dados.inicio);
    var fimFiltro = texto_(dados.fim);
    var instaladorFiltro = texto_(dados.instalador);
    var pedidoFiltro = texto_(dados.numeroPedido).toUpperCase();
    if (dataFiltro) {
      itens = itens.filter(function (item) { return item.data === dataFiltro; });
    }
    if (inicioFiltro) {
      itens = itens.filter(function (item) { return String(item.data) >= inicioFiltro; });
    }
    if (fimFiltro) {
      itens = itens.filter(function (item) { return String(item.data) <= fimFiltro; });
    }
    if (instaladorFiltro) {
      itens = itens.filter(function (item) {
        return normalizarComparacao_(item.instalador) === normalizarComparacao_(instaladorFiltro);
      });
    }
    if (pedidoFiltro) {
      itens = itens.filter(function (item) {
        return String(item.numeroPedido).toUpperCase() === pedidoFiltro;
      });
    }
    itens.sort(function (a, b) {
      var chaveA = String(a.data) + ' ' + String(a.horaInicio);
      var chaveB = String(b.data) + ' ' + String(b.horaInicio);
      return chaveA.localeCompare(chaveB);
    });
    return itens;
  }

  if (op === 'salvar') {
    exigirPerfil_(usuario, ['administrador', 'vendedor', 'instalador'],
      'Seu perfil não pode alterar a agenda.');
    var bruto = dados.item || dados.agenda || dados;

    var instalador = texto_(bruto.instalador);
    if (usuario.perfil === 'instalador') {
      // Instalador só agenda para si mesmo.
      if (instalador &&
          normalizarComparacao_(instalador) !== normalizarComparacao_(usuario.nome) &&
          normalizarComparacao_(instalador) !== normalizarComparacao_(usuario.email)) {
        throw new Error('O instalador só pode agendar instalações para si mesmo.');
      }
      instalador = usuario.nome;
    }
    if (!instalador) throw new Error('Informe o instalador.');

    var data = texto_(bruto.data);
    if (!dataValida_(data)) {
      throw new Error('Data da agenda inválida: use o formato AAAA-MM-DD.');
    }
    var horaInicio = texto_(bruto.horaInicio);
    var horaFim = texto_(bruto.horaFim);
    var minutosInicio = horaParaMinutos_(horaInicio);
    var minutosFim = horaParaMinutos_(horaFim);
    if (minutosInicio === null || minutosFim === null) {
      throw new Error('Horários da agenda inválidos: use o formato HH:MM.');
    }
    if (minutosFim <= minutosInicio) {
      throw new Error('A hora de término deve ser depois da hora de início.');
    }

    var numeroPedido = texto_(bruto.numeroPedido).toUpperCase();
    if (numeroPedido && !buscarPedido_(numeroPedido)) {
      throw new Error('Pedido "' + numeroPedido + '" não encontrado para o agendamento.');
    }

    var itemAgenda = {
      id: texto_(bruto.id) || Utilities.getUuid(),
      numeroPedido: numeroPedido,
      instalador: instalador,
      data: data,
      horaInicio: horaInicio,
      horaFim: horaFim,
      endereco: texto_(bruto.endereco),
      obs: texto_(bruto.obs)
    };

    // Conflito: mesmo instalador, mesmo dia, horários sobrepostos.
    var existentes = lerEntidades_('Agenda');
    for (var i = 0; i < existentes.length; i++) {
      var outro = existentes[i];
      if (outro.id === itemAgenda.id) continue;
      if (normalizarComparacao_(outro.instalador) !== normalizarComparacao_(instalador)) continue;
      if (String(outro.data) !== data) continue;
      var outroInicio = horaParaMinutos_(String(outro.horaInicio));
      var outroFim = horaParaMinutos_(String(outro.horaFim));
      if (outroInicio === null || outroFim === null) continue;
      if (minutosInicio < outroFim && outroInicio < minutosFim) {
        throw new Error('Conflito de agenda: ' + instalador + ' já tem instalação em ' +
          data + ' das ' + outro.horaInicio + ' às ' + outro.horaFim +
          (outro.numeroPedido ? ' (pedido ' + outro.numeroPedido + ')' : '') + '.');
      }
    }

    gravarPorChave_('Agenda', 'id', itemAgenda.id, {
      id: itemAgenda.id,
      numeroPedido: itemAgenda.numeroPedido,
      instalador: itemAgenda.instalador,
      data: itemAgenda.data,
      horaInicio: itemAgenda.horaInicio,
      horaFim: itemAgenda.horaFim,
      atualizadoEm: agoraISO_(),
      json: JSON.stringify(itemAgenda)
    });
    return itemAgenda;
  }

  if (op === 'excluir') {
    exigirPerfil_(usuario, ['administrador', 'vendedor', 'instalador'],
      'Seu perfil não pode alterar a agenda.');
    var idExcluir = texto_(dados.id || (dados.item && dados.item.id));
    if (!idExcluir) throw new Error('Informe o id do agendamento a excluir.');
    if (usuario.perfil === 'instalador') {
      var itensAgenda = lerEntidades_('Agenda');
      var alvo = null;
      for (var k = 0; k < itensAgenda.length; k++) {
        if (itensAgenda[k].id === idExcluir) { alvo = itensAgenda[k]; break; }
      }
      if (!alvo) throw new Error('Agendamento não encontrado.');
      if (!ehAgendaDoInstalador_(alvo, usuario)) {
        throw new Error('O instalador só pode excluir agendamentos próprios.');
      }
    }
    if (excluirRegistrosPorValor_('Agenda', 'id', idExcluir) === 0) {
      throw new Error('Agendamento não encontrado.');
    }
    return { excluido: true, id: idExcluir };
  }

  throw new Error('Operação de agenda desconhecida: "' + op + '". Use listar, salvar ou excluir.');
}

function ehAgendaDoInstalador_(itemAgenda, usuario) {
  var instalador = normalizarComparacao_(itemAgenda.instalador);
  return instalador === normalizarComparacao_(usuario.nome) ||
    instalador === normalizarComparacao_(usuario.email);
}

// ---------------------------------------------------------------------------
// Usuários (somente administrador)
// ---------------------------------------------------------------------------

function acaoUsuarios_(usuario, dados) {
  exigirPerfil_(usuario, ['administrador'],
    'Somente o administrador pode gerenciar usuários.');
  var op = texto_(dados.op) || 'listar';

  if (op === 'listar') {
    return lerRegistros_('Usuarios').map(function (registro) {
      return {
        nome: String(registro.nome || ''),
        email: String(registro.email || '').toLowerCase(),
        perfil: String(registro.perfil || ''),
        ativo: paraBooleano_(registro.ativo, true),
        criadoEm: textoData_(registro.criadoEm),
        atualizadoEm: textoData_(registro.atualizadoEm)
      };
    }).sort(function (a, b) {
      return a.nome.localeCompare(b.nome);
    });
  }

  if (op === 'salvar') {
    var bruto = dados.usuario || dados;
    var email = texto_(bruto.email).toLowerCase();
    var nome = texto_(bruto.nome);
    var perfil = texto_(bruto.perfil);
    if (!emailValido_(email)) throw new Error('Informe um e-mail válido para o usuário.');
    if (!nome) throw new Error('Informe o nome do usuário.');
    if (PERFIS.indexOf(perfil) === -1) {
      throw new Error('Perfil inválido: use ' + PERFIS.join(', ') + '.');
    }
    var ativo = bruto.ativo !== undefined ? paraBooleano_(bruto.ativo, true) : true;
    var senha = (bruto.senha === undefined || bruto.senha === null) ? '' : String(bruto.senha);

    var existente = buscarUsuarioPorEmail_(email);
    if (!existente && !senha) {
      throw new Error('Informe a senha do novo usuário.');
    }
    if (senha && senha.length < 6) {
      throw new Error('A senha deve ter ao menos 6 caracteres.');
    }
    // Não deixa a loja sem administrador ativo.
    if (existente && existente.perfil === 'administrador' && existente.ativo &&
        (perfil !== 'administrador' || !ativo) &&
        contarAdministradoresAtivos_() <= 1) {
      throw new Error('Não é possível rebaixar/desativar o único administrador ativo.');
    }

    var agora = agoraISO_();
    var valores = {
      email: email,
      nome: nome,
      perfil: perfil,
      ativo: ativo,
      atualizadoEm: agora
    };
    if (senha) {
      valores.salt = Utilities.getUuid();
      valores.hash = hashSenha_(valores.salt, senha);
    }
    if (existente) {
      atualizarRegistro_('Usuarios', existente._linha, valores);
      if (senha || !ativo) {
        // Troca de senha/desativação derruba as sessões abertas do usuário.
        excluirRegistrosPorValor_('Sessoes', 'email', email);
      }
    } else {
      valores.criadoEm = agora;
      inserirRegistro_('Usuarios', valores);
    }
    return { nome: nome, email: email, perfil: perfil, ativo: ativo };
  }

  if (op === 'excluir') {
    var emailExcluir = texto_(dados.email || (dados.usuario && dados.usuario.email)).toLowerCase();
    if (!emailExcluir) throw new Error('Informe o e-mail do usuário a excluir.');
    if (emailExcluir === usuario.email) {
      throw new Error('Você não pode excluir o próprio usuário.');
    }
    var alvo = buscarUsuarioPorEmail_(emailExcluir);
    if (!alvo) throw new Error('Usuário não encontrado.');
    if (alvo.perfil === 'administrador' && alvo.ativo &&
        contarAdministradoresAtivos_() <= 1) {
      throw new Error('Não é possível excluir o único administrador ativo.');
    }
    excluirRegistrosPorValor_('Usuarios', 'email', emailExcluir);
    excluirRegistrosPorValor_('Sessoes', 'email', emailExcluir);
    return { excluido: true, email: emailExcluir };
  }

  throw new Error('Operação de usuários desconhecida: "' + op + '". Use listar, salvar ou excluir.');
}

function contarAdministradoresAtivos_() {
  var registros = lerRegistros_('Usuarios');
  var total = 0;
  for (var i = 0; i < registros.length; i++) {
    if (String(registros[i].perfil) === 'administrador' &&
        paraBooleano_(registros[i].ativo, true)) {
      total++;
    }
  }
  return total;
}

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------
// Período atual = [inicio, fim). Período anterior = mesma duração,
// imediatamente antes de "inicio". Razões são frações entre 0 e 1.
// O retorno traz "atual" e "anterior" completos e, por conveniência, os
// campos do período atual também na raiz do objeto.

function acaoMetricas_(usuario, dados) {
  var agora = new Date();
  var fim = dados.fim ? parseData_(dados.fim) : agora;
  var inicio = dados.inicio
    ? parseData_(dados.inicio)
    : new Date(fim.getTime() - 30 * 24 * 60 * 60 * 1000);
  if (!inicio || !fim) {
    throw new Error('Informe o período das métricas com datas ISO válidas (inicio e fim).');
  }
  if (inicio.getTime() >= fim.getTime()) {
    throw new Error('A data inicial das métricas deve ser anterior à data final.');
  }
  var duracao = fim.getTime() - inicio.getTime();
  var inicioAnterior = new Date(inicio.getTime() - duracao);
  var fimAnterior = inicio;

  var pedidos = lerPedidos_();
  var comCustos = podeVerCustos_(usuario);

  var atual = estatisticasPeriodo_(pedidos, inicio, fim, comCustos, agora);
  var anterior = estatisticasPeriodo_(pedidos, inicioAnterior, fimAnterior, comCustos, agora);

  var resultado = {
    periodo: { inicio: inicio.toISOString(), fim: fim.toISOString() },
    periodoAnterior: { inicio: inicioAnterior.toISOString(), fim: fimAnterior.toISOString() },
    atual: atual,
    anterior: anterior,
    faturamentoMensal: faturamentoMensal_(pedidos, fim)
  };

  // Atalhos do período atual na raiz.
  var campos = Object.keys(atual);
  for (var i = 0; i < campos.length; i++) {
    resultado[campos[i]] = atual[campos[i]];
  }
  return resultado;
}

/** Data de referência de venda: aprovação, ou criação se não houver. */
function dataReferenciaVenda_(pedido) {
  return parseData_(pedido.aprovadoEm) || parseData_(pedido.criadoEm);
}

function noPeriodo_(data, inicio, fim) {
  return !!data && data.getTime() >= inicio.getTime() && data.getTime() < fim.getTime();
}

function estatisticasPeriodo_(pedidos, inicio, fim, comCustos, agora) {
  var faturamento = 0;
  var custoFaturado = 0;
  var pedidosFaturados = 0;
  var pedidosCriados = 0;
  var orcamentosAprovados = 0;
  var m2Vendidos = 0;
  var somaPrazosDias = 0;
  var entregasComPrazo = 0;
  var retrabalhoItens = 0;
  var itensProduzidos = 0;

  var pedidosPorStatus = {};
  for (var s = 0; s < STATUS_PEDIDO.length; s++) {
    pedidosPorStatus[STATUS_PEDIDO[s]] = 0;
  }

  var porProduto = {};   // produto -> {produto, quantidade, pedidos, m2, faturamento}
  var porVendedor = {};  // vendedor -> {vendedor, pedidos, faturamento}
  var porMotivoCancelamento = {}; // motivo -> {motivo, quantidade, valor}

  for (var i = 0; i < pedidos.length; i++) {
    var pedido = pedidos[i];
    var criadoEm = parseData_(pedido.criadoEm);
    var referencia = dataReferenciaVenda_(pedido);
    var faturavel = STATUS_FATURAVEIS.indexOf(pedido.status) !== -1;

    if (noPeriodo_(criadoEm, inicio, fim)) {
      pedidosCriados++;
      if (pedidosPorStatus[pedido.status] !== undefined) {
        pedidosPorStatus[pedido.status]++;
      }
      // Conversão: orçamentos criados no período que chegaram a ser aprovados.
      if (pedido.aprovadoEm || faturavel) orcamentosAprovados++;
    }

    if (faturavel && noPeriodo_(referencia, inicio, fim)) {
      pedidosFaturados++;
      faturamento += pedido.total;
      custoFaturado += pedido.custoTotal;
      retrabalhoItens += pedido.retrabalhoItens;
      itensProduzidos += pedido.itensProduzidos;

      var vendedor = pedido.vendedor || 'Sem vendedor';
      if (!porVendedor[vendedor]) {
        porVendedor[vendedor] = { vendedor: vendedor, pedidos: 0, faturamento: 0 };
      }
      porVendedor[vendedor].pedidos++;
      porVendedor[vendedor].faturamento += pedido.total;

      // Rateia o desconto do pedido entre os itens para o ranking.
      var fatorDesconto = pedido.subtotal > 0 ? pedido.total / pedido.subtotal : 1;
      var produtosDoPedido = {};
      for (var j = 0; j < pedido.itens.length; j++) {
        var item = pedido.itens[j];
        var quantidade = Number(item.quantidade) || 0;
        var areaItem = item.metragem != null ? Number(item.metragem) || 0
          : (Number(item.largura) || 0) / 1000 *
            ((Number(item.altura) || 0) / 1000) * quantidade;
        m2Vendidos += areaItem;

        if (!porProduto[item.produto]) {
          porProduto[item.produto] = {
            produto: item.produto, quantidade: 0, pedidos: 0, m2: 0, faturamento: 0
          };
        }
        porProduto[item.produto].quantidade += quantidade;
        porProduto[item.produto].m2 += areaItem;
        porProduto[item.produto].faturamento += (Number(item.total) || 0) * fatorDesconto;
        produtosDoPedido[item.produto] = true;
      }
      var produtosUnicos = Object.keys(produtosDoPedido);
      for (var u = 0; u < produtosUnicos.length; u++) {
        porProduto[produtosUnicos[u]].pedidos++;
      }
    }

    // Prazo médio: entregas concluídas no período.
    var entregueEm = parseData_(pedido.entregueEm);
    var aprovadoEm = parseData_(pedido.aprovadoEm);
    if (entregueEm && aprovadoEm && noPeriodo_(entregueEm, inicio, fim)) {
      somaPrazosDias += (entregueEm.getTime() - aprovadoEm.getTime()) / 86400000;
      entregasComPrazo++;
    }

    // Cancelamentos ocorridos no período (data pelo histórico).
    if (pedido.status === 'Cancelado') {
      var canceladoEm = parseData_(dataCancelamento_(pedido)) ||
        parseData_(pedido.atualizadoEm) || criadoEm;
      if (noPeriodo_(canceladoEm, inicio, fim)) {
        var motivo = pedido.motivoCancelamento || 'Não informado';
        if (!porMotivoCancelamento[motivo]) {
          porMotivoCancelamento[motivo] = { motivo: motivo, quantidade: 0, valor: 0 };
        }
        porMotivoCancelamento[motivo].quantidade++;
        porMotivoCancelamento[motivo].valor += pedido.total;
      }
    }
  }

  var vendasPorProduto = Object.keys(porProduto).map(function (chave) {
    var registro = porProduto[chave];
    return {
      produto: registro.produto,
      quantidade: registro.quantidade,
      pedidos: registro.pedidos,
      m2: arredondar_(registro.m2, 2),
      faturamento: arredondar_(registro.faturamento, 2)
    };
  }).sort(function (a, b) { return b.faturamento - a.faturamento; });

  var rankingVendedores = Object.keys(porVendedor).map(function (chave) {
    var registro = porVendedor[chave];
    return {
      vendedor: registro.vendedor,
      pedidos: registro.pedidos,
      faturamento: arredondar_(registro.faturamento, 2),
      ticketMedio: registro.pedidos > 0
        ? arredondar_(registro.faturamento / registro.pedidos, 2)
        : 0
    };
  }).sort(function (a, b) { return b.faturamento - a.faturamento; });

  var rankingCancelamentos = Object.keys(porMotivoCancelamento).map(function (chave) {
    var registro = porMotivoCancelamento[chave];
    return {
      motivo: registro.motivo,
      quantidade: registro.quantidade,
      valor: arredondar_(registro.valor, 2)
    };
  }).sort(function (a, b) { return b.quantidade - a.quantidade; });

  // Atrasados e inadimplência são fotografias na data-limite do período
  // (sem ultrapassar o instante atual).
  var limite = fim.getTime() < agora.getTime() ? fim : agora;

  return {
    faturamento: arredondar_(faturamento, 2),
    pedidosFaturados: pedidosFaturados,
    pedidosCriados: pedidosCriados,
    ticketMedio: pedidosFaturados > 0 ? arredondar_(faturamento / pedidosFaturados, 2) : 0,
    conversao: pedidosCriados > 0 ? arredondar_(orcamentosAprovados / pedidosCriados * 100, 2) : 0,
    m2Vendidos: arredondar_(m2Vendidos, 2),
    margemBruta: !comCustos
      ? null
      : (faturamento > 0 ? arredondar_((faturamento - custoFaturado) / faturamento * 100, 2) : 0),
    prazoMedioDias: entregasComPrazo > 0
      ? arredondar_(somaPrazosDias / entregasComPrazo, 2)
      : 0,
    atrasados: contarAtrasados_(pedidos, limite),
    retrabalho: itensProduzidos > 0
      ? arredondar_(retrabalhoItens / itensProduzidos * 100, 2)
      : 0,
    inadimplencia: arredondar_(calcularInadimplencia_(pedidos, limite) * 100, 2),
    rankingProdutos: vendasPorProduto.slice(0, 10),
    rankingVendedores: rankingVendedores,
    rankingCancelamentos: rankingCancelamentos,
    pedidosPorStatus: pedidosPorStatus,
    vendasPorProduto: vendasPorProduto
  };
}

/** Pedidos não entregues/cancelados com prazo vencido na data-limite. */
function contarAtrasados_(pedidos, limite) {
  var total = 0;
  for (var i = 0; i < pedidos.length; i++) {
    var pedido = pedidos[i];
    if (pedido.status === 'Cancelado') continue;
    if (!pedido.prazoEntrega) continue;
    var criadoEm = parseData_(pedido.criadoEm);
    if (criadoEm && criadoEm.getTime() > limite.getTime()) continue;
    var entregueEm = parseData_(pedido.entregueEm);
    if (entregueEm && entregueEm.getTime() <= limite.getTime()) continue;
    if (pedido.status === 'Entregue' && !entregueEm) continue;
    if (dataVencida_(pedido.prazoEntrega, limite)) total++;
  }
  return total;
}

/**
 * Inadimplência = valor das parcelas vencidas e não pagas /
 * valor total das parcelas vencidas ou pagas (até a data-limite),
 * desconsiderando pedidos cancelados.
 */
function calcularInadimplencia_(pedidos, limite) {
  var vencidasNaoPagas = 0;
  var base = 0;
  for (var i = 0; i < pedidos.length; i++) {
    var pedido = pedidos[i];
    if (pedido.status === 'Cancelado') continue;
    var parcelas = pedido.financeiro.parcelas || [];
    for (var j = 0; j < parcelas.length; j++) {
      var parcela = parcelas[j];
      var valor = Number(parcela.valor) || 0;
      var vencida = dataVencida_(parcela.vencimento, limite);
      var pagoEm = parseData_(parcela.pagoEm);
      var pagaAteLimite = !!pagoEm && pagoEm.getTime() <= limite.getTime();
      if (vencida || pagaAteLimite) base += valor;
      if (vencida && !pagaAteLimite) vencidasNaoPagas += valor;
    }
  }
  return base > 0 ? arredondar_(vencidasNaoPagas / base, 4) : 0;
}

/** Faturamento dos últimos 12 meses, terminando no mês de "fim". */
function faturamentoMensal_(pedidos, fim) {
  var meses = [];
  var indicePorMes = {};
  for (var i = 11; i >= 0; i--) {
    var dataMes = new Date(fim.getFullYear(), fim.getMonth() - i, 1);
    var chave = dataMes.getFullYear() + '-' + doisDigitos_(dataMes.getMonth() + 1);
    indicePorMes[chave] = meses.length;
    meses.push({ mes: chave, faturamento: 0, pedidos: 0 });
  }
  for (var j = 0; j < pedidos.length; j++) {
    var pedido = pedidos[j];
    if (STATUS_FATURAVEIS.indexOf(pedido.status) === -1) continue;
    var referencia = dataReferenciaVenda_(pedido);
    if (!referencia) continue;
    var chavePedido = referencia.getFullYear() + '-' + doisDigitos_(referencia.getMonth() + 1);
    var indice = indicePorMes[chavePedido];
    if (indice === undefined) continue;
    meses[indice].faturamento += pedido.total;
    meses[indice].pedidos++;
  }
  for (var k = 0; k < meses.length; k++) {
    meses[k].faturamento = arredondar_(meses[k].faturamento, 2);
  }
  return meses;
}

// ---------------------------------------------------------------------------
// Utilidades gerais
// ---------------------------------------------------------------------------

function agoraISO_() {
  return new Date().toISOString();
}

function clonar_(objeto) {
  if (objeto === undefined || objeto === null) return objeto;
  return JSON.parse(JSON.stringify(objeto));
}

/** Mescla profunda: valores de "sobreposicao" vencem os de "base". */
function mesclarProfundo_(base, sobreposicao) {
  var resultado = clonar_(base) || {};
  if (!sobreposicao || typeof sobreposicao !== 'object') return resultado;
  var chaves = Object.keys(sobreposicao);
  for (var i = 0; i < chaves.length; i++) {
    var chave = chaves[i];
    var valorNovo = sobreposicao[chave];
    var valorAtual = resultado[chave];
    if (valorNovo && typeof valorNovo === 'object' && !Array.isArray(valorNovo) &&
        valorAtual && typeof valorAtual === 'object' && !Array.isArray(valorAtual)) {
      resultado[chave] = mesclarProfundo_(valorAtual, valorNovo);
    } else if (valorNovo !== undefined) {
      resultado[chave] = clonar_(valorNovo);
    }
  }
  return resultado;
}

function arredondar_(valor, casas) {
  var fator = Math.pow(10, casas);
  return Math.round((Number(valor) || 0) * fator) / fator;
}

function texto_(valor) {
  if (valor === undefined || valor === null) return '';
  return String(valor).trim();
}

/** Texto de uma célula que pode ter virado Date na planilha. */
function textoData_(valor) {
  if (valor instanceof Date) return valor.toISOString();
  return texto_(valor);
}

function paraBooleano_(valor, padrao) {
  if (valor === undefined || valor === null || valor === '') return padrao;
  if (typeof valor === 'boolean') return valor;
  var texto = String(valor).trim().toLowerCase();
  if (['true', 'verdadeiro', 'sim', '1'].indexOf(texto) !== -1) return true;
  if (['false', 'falso', 'não', 'nao', '0'].indexOf(texto) !== -1) return false;
  return padrao;
}

function numeroObrigatorio_(valor, rotulo) {
  if (valor === undefined || valor === null || valor === '') {
    throw new Error(rotulo + ': valor não informado.');
  }
  var numero = Number(String(valor).replace(',', '.'));
  if (!isFinite(numero)) {
    throw new Error(rotulo + ': valor numérico inválido "' + valor + '".');
  }
  return numero;
}

function inteiroObrigatorio_(valor, rotulo) {
  var numero = numeroObrigatorio_(valor, rotulo);
  if (Math.floor(numero) !== numero) {
    throw new Error(rotulo + ': deve ser um número inteiro.');
  }
  return numero;
}

function inteiroPositivo_(valor, padrao) {
  var numero = Number(valor);
  if (!isFinite(numero) || numero <= 0) return padrao;
  return Math.floor(numero);
}

function somenteDigitos_(valor) {
  return String(valor || '').replace(/\D/g, '');
}

/** Telefone comparável: só dígitos, sem o código do país (55) quando presente. */
function telefoneComparavel_(valor) {
  var digitos = somenteDigitos_(valor);
  if (digitos.length > 11 && digitos.indexOf('55') === 0) {
    digitos = digitos.substring(2);
  }
  return digitos;
}

function emailValido_(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));
}

/** Comparação tolerante: minúsculas, sem acentos, espaços aparados. */
function normalizarComparacao_(valor) {
  var texto = String(valor || '').trim().toLowerCase();
  if (texto.normalize) {
    texto = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  return texto;
}

function gerarSlug_(nome) {
  return normalizarComparacao_(nome)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function doisDigitos_(numero) {
  return (numero < 10 ? '0' : '') + numero;
}

// ---------------------------------------------------------------------------
// Datas e horários
// ---------------------------------------------------------------------------

/**
 * Converte texto ISO ou AAAA-MM-DD em Date. Datas sem hora são tratadas
 * como meia-noite local (fuso do projeto Apps Script).
 */
function parseData_(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    return isNaN(valor.getTime()) ? null : valor;
  }
  var texto = String(valor).trim();
  var somenteData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (somenteData) {
    var data = new Date(
      Number(somenteData[1]), Number(somenteData[2]) - 1, Number(somenteData[3]));
    return isNaN(data.getTime()) ? null : data;
  }
  var dataHora = new Date(texto);
  return isNaN(dataHora.getTime()) ? null : dataHora;
}

function dataValida_(texto) {
  var partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || ''));
  if (!partes) return false;
  var ano = Number(partes[1]);
  var mes = Number(partes[2]);
  var dia = Number(partes[3]);
  var data = new Date(ano, mes - 1, dia);
  return data.getFullYear() === ano &&
    data.getMonth() === mes - 1 &&
    data.getDate() === dia;
}

/**
 * Normaliza uma data de entrada: mantém AAAA-MM-DD como está e converte
 * datas-hora para ISO. Devolve '' quando vazia e não obrigatória.
 */
function normalizarData_(valor, rotulo, obrigatoria) {
  var texto = texto_(valor);
  if (!texto) {
    if (obrigatoria) throw new Error(rotulo + ': data não informada.');
    return '';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    if (!dataValida_(texto)) throw new Error(rotulo + ': data inválida "' + texto + '".');
    return texto;
  }
  var data = parseData_(texto);
  if (!data) throw new Error(rotulo + ': data inválida "' + texto + '".');
  return data.toISOString();
}

/**
 * Uma data AAAA-MM-DD só está vencida depois que o dia termina; uma
 * data-hora ISO está vencida quando já passou do limite.
 */
function dataVencida_(valor, limite) {
  var texto = texto_(valor);
  if (!texto) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    var hojeLimite = limite.getFullYear() + '-' +
      doisDigitos_(limite.getMonth() + 1) + '-' + doisDigitos_(limite.getDate());
    return texto < hojeLimite;
  }
  var data = parseData_(texto);
  return !!data && data.getTime() < limite.getTime();
}

/** "HH:MM" -> minutos desde a meia-noite, ou null se inválido. */
function horaParaMinutos_(hora) {
  var partes = /^(\d{1,2}):(\d{2})$/.exec(String(hora || '').trim());
  if (!partes) return null;
  var horas = Number(partes[1]);
  var minutos = Number(partes[2]);
  if (horas > 23 || minutos > 59) return null;
  return horas * 60 + minutos;
}
