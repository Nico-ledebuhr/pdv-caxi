# PDV Caxi

App de ponto de venda para feiras (PWA: instala no Android pela tela inicial e funciona offline).
Link: https://nico-ledebuhr.github.io/pdv-caxi/

## Abas
- **Vender**: combos e produtos; no carrinho ajuste quantidade e preço, dê desconto (R$ ou %), escolha o pagamento e veja o troco.
- **Vendas**: resumo do dia (faturado, por pagamento, por produto, descontos, lucro estimado) e lista das vendas deste celular.
- **Encomendas**: cliente, WhatsApp, data de entrega, itens, sinal e status. "Registrar venda" leva a encomenda ao carrinho; ao confirmar ela vira "Entregue".
- **Produtos**: preço e **preço a partir da 2ª unidade** (ex: 1º imã R$ 5, os demais R$ 4). Custo vem da planilha.
- **Combos**: vários produtos por um preço fechado.
- **Planilha**: sincronização, CSV, conexão e backup.

## Como os dados vão para a planilha
- Cada produto vendido vira uma linha na aba **Vendas**. Combos são abertos em seus produtos com o preço do combo dividido proporcionalmente; descontos são divididos entre as linhas. A Observação diz o pagamento, o combo, o desconto e a encomenda.
- Venda de produto que **não está na Base de produtos** vai para a aba **Vendas a cadastrar** (a aba Vendas só aceita nomes da Base). Cadastre o produto na Base com o mesmo nome e as linhas passam para Vendas na próxima sincronização (ou menu **PDV** na planilha).
- Produtos/preços, combos e encomendas ficam nas abas **App Produtos**, **App Combos** e **Encomendas**. Todos os celulares sincronizam com elas; editar direto na planilha também vale (vence a alteração mais recente).
- A sincronização roda sozinha quando há internet, e pelo botão ⟳ no topo.

## Ligar na planilha
1. Planilha → **Extensões → Apps Script**, apague tudo e cole `apps-script.gs` (o app copia o código na aba Planilha).
2. Troque o `TOKEN` por um código seu, **entre aspas**, e salve.
3. Primeira vez: **Implantar → Nova implantação → App da Web**, Executar como *Eu*, acesso *Qualquer pessoa*; cole a URL `/exec` e o código no app.
4. Atualizando o código: **Implantar → Gerenciar implantações → lápis → Versão: Nova versão → Implantar** (a URL não muda).

## Testar no computador
```
node serve.js
```
e abra http://localhost:5173
