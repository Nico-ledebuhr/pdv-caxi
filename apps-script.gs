/**
 * PDV Caxi <-> planilha  (versão 3)
 * Cole este código em Extensões > Apps Script da planilha (substituindo tudo) e
 * implante como "App da Web" (Executar como: Eu / Quem pode acessar: Qualquer pessoa).
 * Ao atualizar: Implantar > Gerenciar implantações > lápis > Versão: Nova versão > Implantar.
 * Troque o TOKEN abaixo (entre aspas!) e use o mesmo código no app.
 */
const TOKEN = 'troque-este-codigo';

const ABA_VENDAS = 'Vendas';
const ABA_BASE = 'Base de produtos';
const ABA_A_CADASTRAR = 'Vendas a cadastrar';

/* ---------- Tabelas sincronizadas com o app ---------- */
const TABELAS = {
  produtos: {
    aba: 'App Produtos',
    cab: ['ID', 'Nome', 'Preço', 'Preço com desconto (2+ un.)', 'Ativo', 'Na Base de produtos?', 'Atualizado em', 'Excluído',
      'Desconto vale para (A partir da 2ª / Todas as unidades)'],
    colAtual: 6, colExcl: 7, porNome: true, moeda: [3, 4],
    paraLinha: (p, ctx) => [p.id, nomeNaBase_(ctx.base, p.nome) || p.nome, num_(p.preco), num_(p.preco2) || '', p.ativo === false ? 'NÃO' : 'SIM',
      nomeNaBase_(ctx.base, p.nome) ? 'SIM' : 'NÃO - incluir na Base', new Date(p.atualizado || 0), p.excluido ? 'SIM' : '',
      p.modo2 === 'todas' ? 'Todas as unidades' : 'A partir da 2ª'],
    deLinha: (r, ctx) => ({ id: String(r[0]), nome: String(r[1]).trim(), preco: num_(r[2]), preco2: num_(r[3]),
      ativo: !/^n/i.test(String(r[4])), naBase: !!nomeNaBase_(ctx.base, r[1]),
      atualizado: ms_(r[6]), excluido: sim_(r[7]), modo2: /todas/i.test(String(r[8])) ? 'todas' : 'segunda' }),
  },
  combos: {
    aba: 'App Combos',
    cab: ['ID', 'Nome', 'Preço', 'Itens (ex: 2x Imã; 1x Botton)', 'Ativo', 'Atualizado em', 'Excluído'],
    colAtual: 5, colExcl: 6, porNome: true, moeda: [3],
    paraLinha: (c) => [c.id, c.nome, num_(c.preco), itensTxt_(c.itens, false), c.ativo === false ? 'NÃO' : 'SIM',
      new Date(c.atualizado || 0), c.excluido ? 'SIM' : ''],
    deLinha: (r) => ({ id: String(r[0]), nome: String(r[1]).trim(), preco: num_(r[2]), itens: itensDe_(r[3]),
      ativo: !/^n/i.test(String(r[4])), atualizado: ms_(r[5]), excluido: sim_(r[6]) }),
  },
  encomendas: {
    aba: 'Encomendas',
    cab: ['ID', 'Criada em', 'Cliente', 'Contato', 'Entrega', 'Itens (ex: 2x Imã @ 5,00)', 'Total', 'Sinal', 'Falta',
      'Status', 'Observação', 'Venda (ID)', 'Atualizado em', 'Excluído'],
    colAtual: 12, colExcl: 13, porNome: false, moeda: [7, 8, 9],
    paraLinha: (e, ctx) => [e.id, new Date(e.criada || Date.now()), e.cliente || '', e.contato || '', e.entrega ? data_(e.entrega, ctx.tz) : '',
      itensTxt_(e.itens, true), num_(e.total), num_(e.sinal), num_(e.total) - num_(e.sinal), e.status || 'Pendente',
      e.obs || '', e.vendaId || '', new Date(e.atualizado || 0), e.excluido ? 'SIM' : ''],
    deLinha: (r, ctx) => ({ id: String(r[0]), criada: ms_(r[1]) || Date.now(), cliente: String(r[2]), contato: String(r[3]),
      entrega: r[4] instanceof Date ? Utilities.formatDate(r[4], ctx.tz, 'yyyy-MM-dd') : String(r[4] || ''),
      itens: itensDe_(r[5]), total: num_(r[6]), sinal: num_(r[7]), status: String(r[9] || 'Pendente'), obs: String(r[10]),
      vendaId: String(r[11] || ''), atualizado: ms_(r[12]), excluido: sim_(r[13]) }),
  },
};

/* ---------- Entrada ---------- */
function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, erro: 'JSON inválido' }); }
  if (!body || body.token !== TOKEN) return json_({ ok: false, erro: 'Código de acesso inválido.' });

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    switch (body.acao) {
      case 'ping': return json_({ ok: true, planilha: ss.getName(), versao: 3 });
      case 'vendas': moverCadastradas_(ss); return json_(gravarVendas_(ss, body.linhas || []));
      case 'listarVendas': return json_(listarVendas_(ss, body.de, body.ate));
      case 'sync': moverCadastradas_(ss); return json_(sincronizar_(ss, body.mudancas || {}));
      default: return json_({ ok: false, erro: 'Ação desconhecida. Atualize o script da planilha.' });
    }
  } catch (err) {
    return json_({ ok: false, erro: 'Erro na planilha: ' + err.message });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({ ok: true, info: 'PDV Caxi: use POST.' });
}

/* Menu na planilha */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('PDV')
    .addItem('Mover vendas de produtos já cadastrados', 'menuMover')
    .addToUi();
}
function menuMover() {
  const n = moverCadastradas_(SpreadsheetApp.getActiveSpreadsheet());
  SpreadsheetApp.getUi().alert(n ? n + ' linha(s) movidas para a aba Vendas.' : 'Nenhuma venda pendente com produto já cadastrado.');
}

/* Quando alguém edita as abas do app direto na planilha, marca a hora (para o app saber que mudou). */
function onEdit(e) {
  const sh = e.range.getSheet();
  const def = Object.values(TABELAS).find(t => t.aba === sh.getName());
  if (!def) return;
  const r0 = Math.max(e.range.getRow(), 2), r1 = e.range.getLastRow();
  if (r1 < 2) return;
  const c0 = e.range.getColumn(), c1 = e.range.getLastColumn();
  if (c0 === def.colAtual + 1 && c1 === def.colAtual + 1) return;
  const n = r1 - r0 + 1;
  const ids = sh.getRange(r0, 1, n, 3).getValues();
  const agora = new Date();
  const novosIds = ids.map((r, i) => [r[0] || ((r[1] || r[2]) ? 'u' + agora.getTime().toString(36) + i : '')]);
  sh.getRange(r0, 1, n, 1).setValues(novosIds);
  sh.getRange(r0, def.colAtual + 1, n, 1).setValues(novosIds.map(r => [r[0] ? agora : '']));
}

/* ---------- Base de produtos ---------- */
function base_(ss) {
  const sh = ss.getSheetByName(ABA_BASE);
  const out = {};
  const n = sh.getLastRow() - 2;
  if (n <= 0) return out;
  sh.getRange(3, 1, n, 2).getValues().forEach(r => {
    const nome = String(r[0]).trim();
    if (nome) out[nome] = Number(r[1]) || 0;
  });
  return out;
}
function nomeNaBase_(base, nome) {
  nome = String(nome || '').trim();
  if (base[nome] !== undefined) return nome;
  const l = nome.toLowerCase();
  return Object.keys(base).find(k => k.toLowerCase() === l) || null;
}

/* ---------- Vendas ---------- */
function gravarVendas_(ss, linhas) {
  const props = PropertiesService.getScriptProperties();
  const jaEnviadas = props.getProperties();
  const todasIds = [...new Set(linhas.map(l => l.venda))];
  const novas = linhas.filter(l => !jaEnviadas['v_' + l.venda]);
  if (!novas.length) return { ok: true, inseridas: 0, aCadastrar: 0, vendas: todasIds };

  const base = base_(ss);
  const tz = ss.getSpreadsheetTimeZone();
  const boas = [], fora = [];
  novas.forEach(l => {
    const nome = nomeNaBase_(base, l.produto);
    const linha = [data_(l.data, tz), l.local || '', l.cidade || '', nome || l.produto, Number(l.qtd) || 0, Number(l.preco) || 0,
      l.obs || '', l.vendedor || '', l.venda || ''];
    (nome ? boas : fora).push(linha);
  });

  if (boas.length) adicionarEmVendas_(ss, boas);
  if (fora.length) {
    const sh = abaACadastrar_(ss);
    sh.getRange(sh.getLastRow() + 1, 1, fora.length, 11).setValues(fora.map(r =>
      [r[0], r[1], r[2], r[3], r[4], r[5], r[4] * r[5], r[6], 'Produto não está na Base de produtos', r[7], r[8]]));
  }

  const marcar = {};
  new Set(novas.map(l => l.venda)).forEach(id => { marcar['v_' + id] = '1'; });
  props.setProperties(marcar, false);
  return { ok: true, inseridas: boas.length, aCadastrar: fora.length, vendas: todasIds };
}

/* Garante as colunas I (Vendedor) e J (ID da venda) na aba Vendas. */
function colunasVendas_(sh) {
  if (sh.getMaxColumns() < 10) sh.insertColumnsAfter(sh.getMaxColumns(), 10 - sh.getMaxColumns());
  const cab = sh.getRange(1, 9, 1, 2).getValues()[0];
  if (cab[0] !== 'Vendedor' || cab[1] !== 'ID da venda') {
    sh.getRange(1, 9, 1, 2).setValues([['Vendedor', 'ID da venda']]).setFontWeight('bold');
  }
}

/* última linha com Data preenchida (a coluna G tem ARRAYFORMULA, então não usamos getLastRow) */
function ultimaLinhaVendas_(sh) {
  const colA = sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), 1).getValues();
  for (let i = colA.length - 1; i >= 0; i--) {
    if (colA[i][0] !== '' && colA[i][0] !== null) return i + 2;
  }
  return 1;
}

/* linhas: [data, local, cidade, produto, qtd, preço, obs, vendedor, idVenda] -> A-F e H-J (G é ARRAYFORMULA) */
function adicionarEmVendas_(ss, linhas) {
  const sh = ss.getSheetByName(ABA_VENDAS);
  colunasVendas_(sh);
  const inicio = ultimaLinhaVendas_(sh) + 1;
  const falta = inicio + linhas.length - 1 - sh.getMaxRows();
  if (falta > 0) sh.insertRowsAfter(sh.getMaxRows(), falta + 200);
  sh.getRange(inicio, 1, linhas.length, 6).setValues(linhas.map(r => r.slice(0, 6)));
  sh.getRange(inicio, 8, linhas.length, 3).setValues(linhas.map(r => [r[6] || '', r[7] || '', r[8] || '']));
}

const AVISO_A_CADASTRAR = 'Vendas de produtos criados no app que ainda não existem na Base de produtos. Cadastre o produto na Base (mesmo nome) e elas vão para a aba Vendas sozinhas na próxima sincronização (ou menu PDV).';
function abaACadastrar_(ss) {
  let sh = ss.getSheetByName(ABA_A_CADASTRAR);
  if (!sh) {
    sh = ss.insertSheet(ABA_A_CADASTRAR);
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('dd/mm/yyyy');
    sh.getRange('F:G').setNumberFormat('"R$" #,##0.00');
  }
  const cab = sh.getRange(1, 1, 1, 13).getValues()[0];
  if (cab[9] !== 'Vendedor') {
    if (String(cab[10]).indexOf('Vendas de produtos') === 0) sh.getRange(1, 11).setValue(''); // aviso da versão 2 estava em K1
    sh.getRange(1, 1, 1, 11).setValues([['Data', 'Feira / Local', 'Cidade', 'Produto', 'Quantidade', 'Preço unitário', 'Total',
      'Observação', 'Situação', 'Vendedor', 'ID da venda']]).setFontWeight('bold').setBackground('#fde68a');
    sh.getRange(1, 13).setValue(AVISO_A_CADASTRAR);
  }
  return sh;
}

/* Move para Vendas as linhas cujo produto já foi cadastrado na Base. Retorna quantas moveu. */
function moverCadastradas_(ss) {
  if (!ss.getSheetByName(ABA_A_CADASTRAR)) return 0;
  const sh = abaACadastrar_(ss);
  if (sh.getLastRow() < 2) return 0;
  const base = base_(ss);
  const dados = sh.getRange(2, 1, sh.getLastRow() - 1, 11).getValues();
  const mover = [], ficar = [];
  dados.forEach(r => {
    if (!String(r[3]).trim()) return;
    const nome = nomeNaBase_(base, r[3]);
    if (nome) mover.push([r[0], r[1], r[2], nome, r[4], r[5], r[7], r[9], r[10]]);
    else ficar.push(r);
  });
  if (!mover.length) return 0;
  adicionarEmVendas_(ss, mover);
  sh.getRange(2, 1, dados.length, 11).clearContent();
  if (ficar.length) sh.getRange(2, 1, ficar.length, 11).setValues(ficar);
  return mover.length;
}

/* Vendas de todos os vendedores num período (abas Vendas e Vendas a cadastrar). */
function listarVendas_(ss, de, ate) {
  const tz = ss.getSpreadsheetTimeZone();
  de = String(de || '0000-00-00'); ate = String(ate || '9999-99-99');
  const out = [];
  const ler = (sh, ncol, mapa, aCadastrar) => {
    if (!sh) return;
    const ult = aCadastrar ? sh.getLastRow() : ultimaLinhaVendas_(sh);
    if (ult < 2) return;
    sh.getRange(2, 1, ult - 1, ncol).getValues().forEach((r, i) => {
      if (!(r[0] instanceof Date) || !String(r[3]).trim()) return;
      const d = Utilities.formatDate(r[0], tz, 'yyyy-MM-dd');
      if (d < de || d > ate) return;
      const qtd = Number(r[4]) || 0, preco = Number(r[5]) || 0;
      out.push({ data: d, local: String(r[1]), cidade: String(r[2]), produto: String(r[3]).trim(), qtd, preco,
        total: Math.round(qtd * preco * 100) / 100, obs: String(r[7] || ''), vendedor: String(r[mapa.vendedor] || ''),
        venda: String(r[mapa.venda] || ''), linha: (aCadastrar ? 'c' : 'v') + (i + 2) });
    });
  };
  const shV = ss.getSheetByName(ABA_VENDAS);
  colunasVendas_(shV);
  ler(shV, 10, { vendedor: 8, venda: 9 }, false);
  ler(ss.getSheetByName(ABA_A_CADASTRAR), 11, { vendedor: 9, venda: 10 }, true);
  return { ok: true, linhas: out };
}

/* ---------- Sincronização ---------- */
function sincronizar_(ss, mudancas) {
  const ctx = { base: base_(ss), tz: ss.getSpreadsheetTimeZone() };
  const out = { ok: true, custos: ctx.base, aCadastrar: 0 };
  Object.keys(TABELAS).forEach(nome => {
    const extras = nome === 'produtos'
      ? Object.keys(ctx.base).map(n => ({ id: 'base-' + n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\W+/g, '-'), nome: n, preco: 0, ativo: true, atualizado: 1 }))
      : [];
    out[nome] = sincTabela_(ss, TABELAS[nome], mudancas[nome] || [], extras, ctx);
  });
  const pend = ss.getSheetByName(ABA_A_CADASTRAR);
  if (pend) out.aCadastrar = Math.max(pend.getLastRow() - 1, 0);
  return out;
}

function sincTabela_(ss, def, recebidos, extras, ctx) {
  let sh = ss.getSheetByName(def.aba);
  if (!sh) {
    sh = ss.insertSheet(def.aba);
    sh.getRange(1, 1, 1, def.cab.length).setValues([def.cab]).setFontWeight('bold').setBackground('#ede9fe');
    sh.setFrozenRows(1);
    def.moeda.forEach(c => sh.getRange(2, c, sh.getMaxRows() - 1, 1).setNumberFormat('"R$" #,##0.00'));
    sh.getRange(2, def.colAtual + 1, sh.getMaxRows() - 1, 1).setNumberFormat('dd/mm/yyyy hh:mm:ss');
  }
  const cabAtual = sh.getRange(1, 1, 1, def.cab.length).getValues()[0];
  if (cabAtual.join('|') !== def.cab.join('|')) { // aba criada por uma versão anterior: atualiza o cabeçalho
    sh.getRange(1, 1, 1, def.cab.length).setValues([def.cab]).setFontWeight('bold').setBackground('#ede9fe');
  }
  const ncol = def.cab.length;
  const ult = sh.getLastRow();
  const dados = ult > 1 ? sh.getRange(2, 1, ult - 1, ncol).getValues().filter(r => String(r[0]).trim()) : [];
  const recs = dados.map(r => def.deLinha(r, ctx));

  const porId = {}, porNome = {};
  // por nome: um registro ativo tem prioridade sobre um excluído com o mesmo nome
  const indexar = (r, i) => {
    porId[r.id] = i;
    if (!def.porNome || !r.nome) return;
    const k = String(r.nome).trim().toLowerCase(), j = porNome[k];
    if (j === undefined || j === i || recs[j].excluido) porNome[k] = i;
  };
  recs.forEach(indexar);

  let mudou = false;
  const aplicar = (rec, soSeNovo) => {
    if (!rec || !rec.id) return;
    let i = porId[rec.id];
    if (i === undefined && def.porNome && rec.nome) {
      i = porNome[String(rec.nome).trim().toLowerCase()];
      if (i !== undefined) rec.id = recs[i].id; // mesmo produto criado em outro celular
    }
    if (i === undefined) {
      recs.push(rec); indexar(rec, recs.length - 1); mudou = true;
    } else if (!soSeNovo && Number(rec.atualizado || 0) > recs[i].atualizado + 999) {
      recs[i] = rec; indexar(rec, i); mudou = true;
    }
  };
  extras.forEach(r => aplicar(r, true));
  recebidos.forEach(r => aplicar(r, false));

  const linhas = recs.map(r => def.paraLinha(r, ctx));
  if (mudou || def.porNome) { // produtos: sempre reescreve para atualizar "Na Base?"
    if (ult > 1) sh.getRange(2, 1, ult - 1, ncol).clearContent();
    if (linhas.length) sh.getRange(2, 1, linhas.length, ncol).setValues(linhas);
  }
  return linhas.map(l => def.deLinha(l, ctx));
}

/* ---------- Utilidades ---------- */
function itensTxt_(itens, comPreco) {
  return (itens || []).map(i => i.qtd + 'x ' + i.nome + (comPreco ? ' @ ' + num_(i.preco).toFixed(2).replace('.', ',') : '')).join('; ');
}
function itensDe_(txt) {
  return String(txt || '').split(';').map(s => s.trim()).filter(Boolean).map(s => {
    const m = s.match(/^(\d+)\s*x\s*(.+?)(?:\s*@\s*([\d.,]+))?$/i);
    if (!m) return { qtd: 1, nome: s, preco: 0 };
    return { qtd: Number(m[1]), nome: m[2].trim(), preco: m[3] ? num_(m[3]) : 0 };
  });
}
function num_(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').replace(/[^\d,.-]/g, '');
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s) || 0;
}
function ms_(v) { return v instanceof Date ? v.getTime() : (Number(v) || 0); }
function sim_(v) { return /^s/i.test(String(v)) || v === true; }
/* 'aaaa-mm-dd' -> data à meia-noite no fuso da PLANILHA (não do projeto do script) */
function data_(iso, tz) {
  const s = String(iso).slice(0, 10);
  if (tz) return Utilities.parseDate(s, tz, 'yyyy-MM-dd');
  const p = s.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
