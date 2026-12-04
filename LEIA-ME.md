# PDV Caxi

App de ponto de venda para feiras (PWA: instala no Android pela tela inicial e funciona offline).

## O que faz
- **Vender**: toque nos produtos para montar o carrinho; em *Finalizar* ajuste quantidades e preço, escolha o pagamento (Pix, Dinheiro, Crédito, Débito), veja o troco e confirme.
- **Vendas**: resumo do dia (faturado, nº de vendas, itens, por pagamento, por produto e lucro estimado com o custo da planilha), lista das vendas e exclusão.
- **Produtos**: os 18 produtos da aba *Base de produtos* já vêm cadastrados com o custo. Preencha o **preço de venda** de cada um (ou digite no carrinho na primeira venda: o app lembra).
- **Exportar**: envia as vendas pendentes direto para a aba **Vendas** da planilha (uma linha por produto: Data, Feira/Local, Cidade, Produto, Quantidade, Preço unitário e Observação = forma de pagamento + obs). A coluna *Total* continua sendo calculada pela planilha. Também gera CSV e backup.

## Ligar na planilha (uma vez)
1. Planilha → **Extensões → Apps Script**, cole o conteúdo de `apps-script.gs` (o app também mostra e copia o código na aba Exportar).
2. Troque o `TOKEN` por um código seu e salve.
3. **Implantar → Nova implantação → App da Web**, Executar como *Eu*, acesso *Qualquer pessoa*.
4. Cole a URL `/exec` e o código no app (aba Exportar) e toque em **Testar conexão**.

O script não duplica vendas se o celular reenviar. O nome do produto precisa ser igual ao da planilha (a coluna Produto da aba Vendas tem lista suspensa).

## Colocar no celular
O app precisa estar num endereço **https** para instalar. Opções gratuitas:
- **Netlify Drop** (https://app.netlify.com/drop): arraste a pasta `pdv-caxi` e use o link gerado.
- **GitHub Pages**: suba a pasta num repositório e ative Pages.

No Android, abra o link no Chrome → menu ⋮ → **Instalar app** / *Adicionar à tela inicial*.

Os dados ficam só no celular (armazenamento do navegador). Use *Baixar backup* de vez em quando.

## Testar no computador
```
node serve.js
```
e abra http://localhost:5173
