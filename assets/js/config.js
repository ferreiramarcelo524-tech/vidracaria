/* ============================================================
   Vidraçaria — Configuração geral da loja
   ------------------------------------------------------------
   Este arquivo deve ser carregado ANTES de comum.js e api.js.

   COMO SAIR DO MODO DEMO E LIGAR NO SERVIDOR (Google Apps Script):
   1. Publique o backend no Google Apps Script como "Aplicativo da Web"
      (Implantar > Nova implantação > Aplicativo da Web,
       executar como: você / quem tem acesso: qualquer pessoa).
   2. Copie a URL gerada (termina em "/exec"), por exemplo:
      https://script.google.com/macros/s/AKfyc.../exec
   3. Cole essa URL no campo API_URL abaixo, entre as aspas.

   Enquanto API_URL estiver VAZIA (''), o sistema roda em MODO DEMO
   LOCAL: nenhum dado sai do navegador. Tudo (pedidos, clientes,
   estoque, agenda, usuários de demonstração) fica salvo no
   localStorage deste computador, na chave 'vd_demo_db_v1'.
   É ideal para testar e apresentar o sistema, mas os dados não são
   compartilhados entre aparelhos e podem ser apagados ao limpar o
   navegador. Para uso real na loja, preencha a API_URL.
   ============================================================ */
window.VD_CONFIG = {
  // URL do Apps Script (termina em /exec). Vazia = modo demo local.
  API_URL: '',

  // Nome da loja exibido nas telas, orçamentos e mensagens.
  LOJA_NOME: 'Amazon Vidros e Alumínios Eireli',
  LOJA_FANTASIA: 'Amazon Glass',

  // WhatsApp da loja só com dígitos, com código do país e DDD.
  // Exemplo: 55 (Brasil) + 11 (DDD) + 999999999 (número).
  LOJA_WHATSAPP: '559491228108',
  LOJA_TELEFONE: '94 91228-108',

  // Endereço da loja (opcional; exibido no rodapé/orçamento quando preenchido).
  LOJA_ENDERECO: 'Rua das Torres, 4 - Nossa Sra. Aparecida - Marabá - PA - 68504-130',

  // Área mínima cobrada por peça, em m² (o preço padrão também guarda
  // esse valor em precos.areaMinimaM2; este aqui é o padrão inicial).
  AREA_MINIMA_PADRAO: 0,

  // Desconto padrão no Pix (%) exibido no simulador/resumo do cliente.
  // O cliente pode ajustar na tela; a loja confirma no fechamento.
  DESCONTO_PIX_PCT: 5,

  // Parcelamento máximo exibido na simulação (sem juros na tela).
  PARCELAS_MAX: 12
};
