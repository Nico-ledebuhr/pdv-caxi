/**
 * PDV Caxi -> planilha
 * Cole este código em Extensões > Apps Script da planilha e implante como
 * "App da Web" (Executar como: Eu / Quem pode acessar: Qualquer pessoa).
 * Troque o TOKEN abaixo e use o mesmo código no app.
 */
const TOKEN = 'troque-este-codigo';
const ABA_VENDAS = 'Vendas';
const ABA_PRODUTOS = 'Base de produtos';

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, erro: 'JSON inválido' }); }
  if (!body || body.token !== TOKEN) return json_({ ok: false, erro: 'Código de acesso inválido.' });

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  switch (body.acao) {
    case 'ping': return json_({ ok: true, planilha: ss.getName() });
    case 'produtos': return json_({ ok: true, produtos: lerProdutos_(ss) });
    case 'vendas': return json_(gravarVendas_(ss, body.linhas || []));
    default: return json_({ ok: false, erro: 'Ação desconhecida' });
  }
}

function doGet() {
  return json_({ ok: true, info: 'PDV Caxi: use POST.' });
}

function lerProdutos_(ss) {
  const sh = ss.getSheetByName(ABA_PRODUTOS);
  const n = sh.getLastRow() - 2;
  if (n <= 0) return [];
  return sh.getRange(3, 1, n, 2).getValues()
    .filter(r => String(r[0]).trim())
    .map(r => ({ nome: String(r[0]).trim(), custo: Number(r[1]) || 0 }));
}

function gravarVendas_(ss, linhas) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const jaEnviadas = props.getProperties();
    const todasIds = [...new Set(linhas.map(l => l.venda))];
    // ignora vendas que já chegaram antes (evita duplicar se o celular reenviar)
    const novas = linhas.filter(l => !jaEnviadas['v_' + l.venda]);
    if (!novas.length) return { ok: true, inseridas: 0, vendas: todasIds };

    const sh = ss.getSheetByName(ABA_VENDAS);
    // última linha com Data preenchida (a coluna G tem ARRAYFORMULA, então não usamos getLastRow)
    const colA = sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 1).getValues();
    let ultima = 1;
    for (let i = colA.length - 1; i >= 0; i--) {
      if (colA[i][0] !== '' && colA[i][0] !== null) { ultima = i + 2; break; }
    }
    const inicio = ultima + 1;
    const falta = inicio + novas.length - 1 - sh.getMaxRows();
    if (falta > 0) sh.insertRowsAfter(sh.getMaxRows(), falta + 200);

    // Colunas A-F e H (G = Total é calculada pela planilha)
    sh.getRange(inicio, 1, novas.length, 6).setValues(novas.map(l => [
      data_(l.data), l.local || '', l.cidade || '', l.produto, Number(l.qtd) || 0, Number(l.preco) || 0,
    ]));
    sh.getRange(inicio, 8, novas.length, 1).setValues(novas.map(l => [l.obs || '']));

    const marcar = {};
    new Set(novas.map(l => l.venda)).forEach(id => { marcar['v_' + id] = '1'; });
    props.setProperties(marcar, false);

    return { ok: true, inseridas: novas.length, linha: inicio, vendas: todasIds };
  } catch (err) {
    return { ok: false, erro: 'Erro na planilha: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

function data_(iso) {
  const p = String(iso).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
