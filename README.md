# Sistema de Gestão de Pedidos — Amazon Vidros e Alumínios (Amazon Glass)

Sistema completo em **HTML, CSS e JavaScript puro** (sem bibliotecas), hospedável no
**GitHub Pages**, com **Google Apps Script + Google Sheets** como back-end.

- **Cliente** (`index.html`): monta orçamento com preview em SVG em tempo real, carrinho,
  PDF (impressão) e envio por WhatsApp; acompanha o pedido por número + telefone.
- **Painel da loja** (`admin.html`): login por perfil, Kanban com arrastar e soltar, busca e
  filtros, ordem de produção, agenda de instalações sem conflito, clientes, produtos e preços,
  estoque, financeiro e métricas com gráficos.

---

## 1. Testar agora, sem publicar nada (modo demo)

Enquanto `API_URL` estiver vazia em `assets/js/config.js`, o sistema roda **100% local**
(`localStorage`), com preços, usuários e pedidos de exemplo em todos os status.

1. Abra `index.html` no navegador (duplo clique funciona) e monte um orçamento.
2. Abra `admin.html` e entre com um dos usuários demo:

| Perfil        | E-mail                        | Senha       | Pode fazer |
|---------------|-------------------------------|-------------|------------|
| Administrador | `admin@vidracaria.local`      | `admin123`  | Tudo, inclusive usuários e preços; desconto até 30% |
| Vendedor      | `vendedor@vidracaria.local`   | `venda123`  | Pedidos, clientes, agenda, financeiro, métricas; desconto até 10% |
| Produção      | `producao@vidracaria.local`   | `prod123`   | Pedidos (Em produção/Pronto) e agenda; sem valores/custos |
| Instalador    | `instalador@vidracaria.local` | `inst123`   | Pedidos (Em instalação/Entregue) e a própria agenda; sem valores |

> Os dados demo ficam só no seu navegador. No painel, com `API_URL` vazia, há o botão
> **“Restaurar dados demo”** para voltar ao estado inicial. As senhas demo em texto puro
> existem apenas nesse banco local de demonstração — no servidor é hash com salt.

Personalize a loja em `assets/js/config.js`: `LOJA_NOME`, `LOJA_FANTASIA`,
`LOJA_WHATSAPP` (formato `55` + DDD + número, só dígitos), `LOJA_TELEFONE`
e `LOJA_ENDERECO`. Os valores padrão já são os da Amazon Glass (Marabá-PA),
extraídos do orçamento real da loja — confira o WhatsApp antes de divulgar.

## 1.1 Fluxo de projeto (baseado nos projetos reais da loja)

O sistema foi ajustado a partir de folhas de projeto e orçamentos reais:

- **Projeto**: cada pedido/item guarda referência do cliente (padrão `Y-...`),
  projetista, modelo (único por folha), nº do projeto (mesmo em todas as
  folhas), nº do cliente, data de entrega, vendedor(a) e os campos
  *impresso deste lado/oposto*. Nas folhas o **vão é Altura × Largura**.
- **Vão × peças**: o formulário pede a medida do **vão**; as peças são derivadas
  com descontos/transpasse por produto (`VD.DESCONTOS_PADRAO` em `comum.js`,
  editável por item em `item.descontos`) ou informadas explicitamente
  (`item.pecas`: largura, altura, quantidade X1/X4, ferragens por código com
  posição, furos Ø/distância/altura e recortes). A **metragem faturável**
  segue a regra das folhas reais: cada dimensão da peça é arredondada **para
  cima ao múltiplo de 50 mm** antes de multiplicar (ex.: peça 715×1082 →
  750×1100 = 0,825 m²); ela alimenta preço e métricas, e a área real fica
  guardada à parte. Sem metragem mínima aparente nas folhas, o padrão de
  área mínima é 0 (configurável).
- **Regras vão → peça observadas** (editáveis em `VD.DESCONTOS_PADRAO` /
  `DESCONTOS_PADRAO_`): folha móvel altura −20; fixo de janela −60 e de box
  −55 (móvel 50 mm mais larga que o fixo; transpasse janela 2F +51, box +50,
  janela 4F larguras iguais); porta pivotante −15/−10; fixo/basculante com
  presilhas −10/−10 (com perfil U, `item.perfilU`: −25/−25); porta de correr
  1 folha de obra **+50/+50** e avulsa "padrão" (`item.padrao`, título com
  sufixo PADRAO, `item.semRoldanas` imprime o alerta SEM ROLDANAS) com
  peça = vão; Light Holder altura −60 e soma das larguras = vão +30
  (central 120 mm menor); porta de correr 2 folhas altura −15 e soma das
  larguras = vão −16. Cotas padrão: fechadura/puxador de porta a 1050 mm da
  base, puxador com 300 mm entre furos, presilha lateral de basculante a
  40% da altura, recorte de porta de correr 83×13.
- **Produtos reais**: porta de correr 1 e 2 folhas, porta pivotante, janela
  2F e 4F, box padrão, box-pia, sistema Light Holder 3 folhas,
  basculante/fixo com presilhas, espelho, vidro fixo e vidro sob medida.
- **Catálogo codificado**: perfis/ferragens por código (ex.: `AG-109-PT`,
  `HE-3530-PT`, `TQ-50-A-PT`; sufixo `-PT` = preto) e códigos de desenho
  (`1101`/`1103` pivôs, `1123`/`1523`/`1335` presilhas, `1125` roldana,
  `1570`/`1571` fechos de janela, `1520` fechadura pivotante, `1629` furo
  de puxador, `3530`, `U1108/U1109` perfil U — descrições inferidas da
  posição no desenho, a confirmar),
  vendáveis por unidade e editáveis em **Produtos e preços** no painel.
  No pedido manual, lance em *Ferragens codificadas* como `HE-3530-PT:2, AG-035-PT:1`.
- **Documentos no padrão da loja**: orçamento imprimível com cabeçalho completo
  (cód. cliente, CPF/CNPJ, endereço/bairro/cidade/CEP/rota, datas, nº projeto,
  nº ped. cliente, forma/condição de pagamento) e tabela
  Qtde/Cód/Descrição/M2/Unid/Tam/Unit/Total; **folha de projeto técnico** por
  item (grade CLIENTE/PEDIDO DO CLIENTE/METRAGEM/PEÇAS/Modelo..., título do
  material, desenho com medidas em vermelho, Xqtd, códigos de ferragem,
  furos/recortes, vão (AxL) no rodapé, tabela QUANTIDADE/LARGURA/ALTURA,
  observações e vendedor(a)). O orçamento fecha com Total Qtde, M2 Total,
  Valor/Acréscimo/Desconto/% Desc/Total, aviso de conferência e linha
  MERCADORIA CONFERIDA. A ordem de produção do painel imprime as
  folhas de projeto; o preview do cliente usa o mesmo desenho técnico.
- Preços dos itens codificados que constavam no orçamento real entraram como
  exemplo editável; códigos só de desenho estão com preço 0 até a loja precificar.

---

## 2. Publicar de verdade (Google Sheets + Apps Script + GitHub Pages)

### Passo 1 — Criar a planilha e o back-end

1. Crie uma planilha nova no Google Sheets (ex.: “Vidraçaria — Sistema”).
2. Menu **Extensões → Apps Script**. Apague o conteúdo e cole todo o arquivo
   `backend/Code.gs`. Salve.
3. Rode a função `doGet` uma vez pelo editor (▶) e autorize o acesso quando o Google pedir.
   Isso cria automaticamente as abas (ver seção 3) e o usuário administrador inicial.
4. **Implantar → Nova implantação → App da Web**:
   - Executar como: **Eu** (sua conta);
   - Quem pode acessar: **Qualquer pessoa** (o cliente precisa orçar/acompanhar sem login;
     as ações internas exigem login e token de sessão mesmo assim).
5. Copie a URL gerada (termina em `/exec`).

### Passo 2 — Ligar o front-end ao back-end

Em `assets/js/config.js`, cole a URL:

```js
window.VD_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/SEU_ID/exec',
  LOJA_NOME: 'Sua Vidraçaria',
  LOJA_WHATSAPP: '5594999999999',
  ...
};
```

Com `API_URL` preenchida, o modo demo desliga e tudo passa a ir para a planilha.
As chamadas são `POST` com `Content-Type: text/plain` (evita o bloqueio de CORS do
Apps Script) e resposta em JSON.

### Passo 3 — Publicar no GitHub Pages

1. Crie um repositório no GitHub e envie **todos os arquivos desta pasta**
   (menos, se quiser, a pasta `backend/` — ela não precisa ir para o Pages).
2. No repositório: **Settings → Pages → Branch: `main` / (root) → Save**.
3. Em alguns minutos: `https://SEU_USUARIO.github.io/SEU_REPO/` é a área do cliente e
   `.../admin.html` é o painel.

### Passo 4 — Primeiro acesso e segurança

1. Entre no painel com `admin@vidracaria.local` / `admin123` e **troque a senha**
   (aba Usuários) e crie os usuários reais da equipe. Apague os que não usar.
2. Ajuste preços, ferragens e área mínima na aba **Produtos e preços**.
3. Sempre que alterar o `Code.gs`, faça **Implantar → Gerenciar implantações → Editar →
   Nova versão** para a mudança valer na mesma URL.

---

## 3. Estrutura

```
vidracaria/
├── index.html              Área do cliente (orçamento + acompanhamento)
├── admin.html              Painel da loja (login + abas)
├── assets/
│   ├── css/estilo.css      Estilo completo (responsivo + impressão)
│   └── js/
│       ├── config.js       URL da API, nome/WhatsApp da loja
│       ├── comum.js        Catálogo, limites, cálculo de preço, formatação R$/datas
│       ├── api.js          Comunicação com o Apps Script + modo demo local completo
│       ├── cliente.js      Orçamento, preview SVG, carrinho, PDF, WhatsApp, acompanhamento
│       ├── admin.js        Kanban, pedidos, agenda, clientes, preços, estoque, financeiro, usuários
│       └── metricas.js     Indicadores, rankings e gráficos em SVG próprio
├── backend/
│   └── Code.gs             Apps Script: API, regras, permissões, métricas (colar na planilha)
└── README.md               Este arquivo
```

### Abas criadas na planilha

`Config`, `Usuarios`, `Sessoes`, `Clientes`, `Produtos`, `Precos`, `Ferragens`, `Estoque`,
`Pedidos`, `ItensPedido`, `Historico`, `Financeiro`, `Agenda`, `Cancelamentos`.

As abas têm colunas-chave legíveis (número, status, telefone, datas, valores) e uma coluna
`json` com o registro completo — dá para consultar a planilha manualmente, mas **edite os
dados pelo painel** para não quebrar o JSON. Senhas ficam como hash SHA-256 com salt
(colunas `salt`/`hash`), nunca em texto puro. Sessões expiram em 8 horas.

---

## 4. Regras de cálculo e limites

**Preço da peça** =
`área cobrada × preço do m² + acabamento + ferragens + instalação`, vezes a quantidade,
menos o desconto do pedido.

- **Área cobrada** = maior entre a área real (largura × altura) e a **área mínima por peça**
  (padrão **0** — sem mínimo, como nas folhas reais; configurável em Produtos e preços).
- **Preço do m²** = tabela por tipo (comum/temperado/laminado) × espessura (4/6/8/10 mm),
  vezes o multiplicador da cor (incolor 1,00 · verde 1,08 · fumê 1,12 · bronze 1,15).
- **Acabamento**: lapidado/bisotê por metro linear de perímetro; furos por unidade.
- **Instalação** (opcional por item): valor base + valor por m² cobrado.
- **Desconto**: limitado por perfil (administrador 30%, vendedor 10%, produção/instalador 0%)
  e **validado no servidor**, que recalcula todos os preços a partir da tabela — valores
  vindos do navegador nunca são aceitos como verdade.
- **Número do pedido**: `VD-AAAA-0001`, sequencial por ano, gerado com `LockService`
  (sem duplicidade mesmo com envios simultâneos).
- **Cliente** só acompanha com número + telefone e nunca recebe custos nem dados de outros.
- **Agenda**: conflito = mesmo instalador, mesmo dia, horários sobrepostos (validado na tela
  e no servidor).

**Limites de medida por produto (mm)** — ajustáveis em `assets/js/comum.js` (`VD.PRODUTOS`)
e espelhados no servidor:

| Produto | Largura | Altura |
|---------|---------|--------|
| Vidro sob medida | 50–3000 | 50–3000 |
| Porta | 500–1200 | 1800–2400 |
| Janela | 300–3000 | 300–2000 |
| Box para banheiro | 300–2000 | 1000–2400 |
| Espelho | 100–3000 | 100–3000 |

Os preços de exemplo (R$/m² etc.) são realistas, mas **devem ser trocados pelos da loja**
na aba Produtos e preços (ou direto na aba `Precos` da planilha, com cuidado).

---

## 5. O que cada parte faz

**Cliente:** produtos vidro sob medida, porta, janela, box e espelho; tipo, espessura, cor,
acabamento, furos, ferragens, instalação; medidas em mm com limites; preview SVG
proporcional (box com fixo+porta, porta com puxador/dobradiças, janela com caixilho, espelho
com moldura) com cotas; carrinho com editar/duplicar/remover; orçamento com PDF via janela
de impressão formatada e envio por WhatsApp; acompanhamento com linha do tempo do status.

**Painel:** perfis administrador/vendedor/produção/instalador; Kanban (Novo, Orçado,
Aprovado, Em produção, Pronto, Em instalação, Entregue, Cancelado) com arrastar e soltar;
busca e filtros por período, status, cliente, produto e vendedor; edição com histórico de
alterações; ordem de produção e orçamento para impressão; agenda de instalações; cadastro de
clientes, produtos/preços e estoque de chapas e ferragens (com alerta de mínimo);
financeiro com entrada, parcelas, saldo a receber e forma de pagamento; usuários (admin).

**Métricas** (período + comparação com o anterior de mesma duração): faturamento (aprovados,
sem cancelados), ticket médio, conversão, m² vendidos, margem bruta (oculta para perfis sem
acesso a custo), prazo médio aprovação→entrega, atrasados, retrabalho, inadimplência,
rankings de produtos/vendedores/motivos de cancelamento e gráficos de faturamento mensal,
pedidos por status e vendas por produto.

---

## 6. Observações e limites conhecidos

- **PDF** é gerado pela janela de impressão do navegador (“Salvar como PDF”), sem biblioteca
  pesada — o layout de impressão já vem formatado.
- O **custo** usado na margem é estimado por percentuais configuráveis no servidor
  (vidro+acabamento, ferragens, instalação); ajuste em `backend/Code.gs`/aba `Precos`.
- A entrada do financeiro é tratada como valor recebido na aprovação; parcelas têm
  vencimento e baixa individual.
- O Apps Script tem cotas diárias do Google (execuções/tempo) — suficientes para uma loja,
  mas não é um servidor para tráfego massivo.
- Backup: a planilha é o banco de dados; use o histórico de versões do Google Sheets e,
  se quiser, faça cópias periódicas dela.

---

## 7. Simulador do cliente (2026-12-17)

Na área do cliente (`index.html`), além do fluxo existente:

- **Sliders de largura/altura do vão** sincronizados com os campos em mm —
  arrastar atualiza desenho técnico, metragem faturável (regra dos 50mm),
  peso e preço na hora.
- **Peso aproximado do vidro** (2,5 kg/m² por mm de espessura, sobre a área
  real das peças), no preview, no carrinho e na mensagem.
- **Duas opções de preço** por item, calculadas da tabela vigente:
  Econômica = vidro incolor; Premium = vidro fumê (mantém fumê/bronze já
  escolhido) + acabamento lapidado. Tocar numa opção aplica cor/acabamento
  ao item; medidas, peças e ferragens não mudam.
- **Pix com desconto configurável** (`DESCONTO_PIX_PCT` em
  `assets/js/config.js`, padrão 5%, ajustável na tela) e **parcelamento
  1x–12x** sem juros na simulação, no resumo do orçamento.
- **Botão “Copiar orçamento”** com a mensagem pronta (itens, opção
  escolhida, peso, total, Pix e parcela), além do envio pelo WhatsApp.
