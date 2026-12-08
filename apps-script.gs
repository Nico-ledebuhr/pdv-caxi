/**
 * PDV Caxi <-> planilha  (versão 4)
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
      case 'ping': return json_({ ok: true, planilha: ss.getName(), versao: 4 });
      case 'vendas': {
        moverCadastradas_(ss);
        const res = gravarVendas_(ss, body.linhas || []);
        if (res.aCadastrar) {
          res.cadastrados = cadastrarNovosSeguro_(ss);
          if (res.cadastrados.length) res.aCadastrar = Math.max(0, res.aCadastrar - moverCadastradas_(ss));
        }
        return json_(res);
      }
      case 'listarVendas': return json_(listarVendas_(ss, body.de, body.ate));
      case 'sync': {
        const doCelular = ((body.mudancas || {}).produtos || []).filter(p => p && !p.excluido).map(p => ({ id: p.id, nome: p.nome }));
        const cadastrados = cadastrarMateriaisSeguro_(ss).concat(cadastrarNovosSeguro_(ss, doCelular));
        moverCadastradas_(ss);
        const res = sincronizar_(ss, body.mudancas || {});
        res.cadastrados = cadastrados;
        return json_(res);
      }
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
    .addItem('Configurar Receitas e cadastro automático (1ª vez)', 'menuConfigurar')
    .addItem('Cadastrar produtos novos na Base', 'menuCadastrar')
    .addItem('Aplicar a aba Receitas na Base', 'menuAplicarReceitas')
    .addItem('Incluir materiais novos (escritos no fim da aba Materiais)', 'menuMateriais')
    .addItem('Mover vendas de produtos já cadastrados', 'menuMover')
    .addSeparator()
    .addItem('Atualizar cores e avisos (onde escrever)', 'menuSinalizar')
    .addToUi();
}
function menuMover() {
  const n = moverCadastradas_(SpreadsheetApp.getActiveSpreadsheet());
  SpreadsheetApp.getUi().alert(n ? n + ' linha(s) movidas para a aba Vendas.' : 'Nenhuma venda pendente com produto já cadastrado.');
}
function menuCadastrar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const novos = cadastrarNovos_(ss);
  const n = moverCadastradas_(ss);
  SpreadsheetApp.getUi().alert(novos.length
    ? 'Incluídos na Base de produtos e no Estoque: ' + novos.join(', ') + '.\n' + n + ' venda(s) foram para a aba Vendas.\nPreencha a receita deles na aba Receitas.'
    : 'Nenhum produto novo: todos os produtos do app já estão na Base.');
}
function menuMateriais() {
  const novos = cadastrarMateriais_(SpreadsheetApp.getActiveSpreadsheet());
  SpreadsheetApp.getUi().alert(novos.length
    ? 'Incluídos na Base de produtos, no Estoque e nas listas: ' + novos.join(', ') + '.\nJá dá para usar na aba Receitas e na Entradas MP.'
    : 'Nenhum material novo. Escreva o material na primeira linha vazia logo abaixo da lista da aba Materiais e rode de novo.');
}
function menuSinalizar() {
  sinalizar_(SpreadsheetApp.getActiveSpreadsheet());
  SpreadsheetApp.getUi().alert('Pronto. Títulos verdes ✏️ = pode escrever. Cinza 🔒 = automático. Laranja 🤖 = preenchido pelo app (só corrija se precisar). A legenda está no topo da aba Como usar.');
}
function menuAplicarReceitas() {
  const r = aplicarReceitas_(SpreadsheetApp.getActiveSpreadsheet());
  SpreadsheetApp.getUi().alert('Receitas aplicadas na Base de produtos: ' + r.linhas + ' linha(s).' + (r.problemas ? '\n' + r.problemas + ' linha(s) com problema: veja a coluna Situação.' : ''));
}
function menuConfigurar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const msgs = [];
  if (!ss.getSheetByName(ABA_RECEITAS)) {
    const r = criarReceitas_(ss);
    msgs.push('Aba Receitas criada com ' + r.linhas + ' linha(s) copiadas da Base de produtos.');
  } else msgs.push('A aba Receitas já existia (não foi alterada).');
  const sh = ss.getSheetByName(ABA_BASE);
  prepararBase_(ss, sh, blocoBase_(sh));
  msgs.push('Base de produtos: produtos sem receita ficam amarelos e a grade de materiais avisa para editar pela aba Receitas.');
  prepararMateriais_(ss);
  const mats = cadastrarMateriais_(ss);
  if (mats.length) msgs.push('Materiais incluídos: ' + mats.join(', ') + '.');
  if (corrigirTotalVendas_(ss)) msgs.push('Aba Vendas: a coluna Total voltou a ser calculada.');
  const novos = cadastrarNovos_(ss);
  const n = moverCadastradas_(ss);
  sinalizar_(ss);
  msgs.push('Cores nos títulos: verde ✏️ = pode escrever, cinza 🔒 = automático, laranja 🤖 = preenchido pelo app. Legenda no topo da aba Como usar.');
  msgs.push(novos.length ? 'Produtos incluídos na Base: ' + novos.join(', ') + ' (' + n + ' venda(s) foram para a aba Vendas).' : 'Nenhum produto novo para incluir.');
  ui.alert(msgs.join('\n\n'));
}

/* Quando alguém edita as abas do app direto na planilha, marca a hora (para o app saber que mudou). */
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() === ABA_MATERIAIS) { renomeouMaterial_(e); return; }
  if (sh.getName() === ABA_RECEITAS) {
    const c0 = e.range.getColumn();
    if (e.range.getLastRow() >= 2 && c0 <= 4) aplicarReceitas_(e.source);
    return;
  }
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

/* ---------- Cadastro automático de produtos ----------
 * A Base de produtos tem um bloco fixo (linha 3 até a última linha com a fórmula de custo SUMPRODUCT).
 * As outras abas (Estoque, validações de Vendas/Produção, Receitas) usam faixas como A3:A21.
 * Para elas crescerem junto, as linhas novas são inseridas ANTES da última linha do bloco
 * (inserir dentro da faixa faz o Planilhas expandir as referências sozinho). */
const ABA_RECEITAS = 'Receitas';
const ABA_ESTOQUE = 'Estoque';
const ABA_PRODUCAO = 'Produção';
const COL_MAT = 3; // coluna C = primeiro material da grade

function blocoBase_(sh) {
  const n = Math.max(sh.getLastRow() - 2, 1);
  const f = sh.getRange(3, 2, n, 1).getFormulas();
  let fim = 0;
  for (let i = 0; i < f.length; i++) {
    if (/SUMPRODUCT/i.test(f[i][0])) fim = i + 3; else if (fim) break;
  }
  if (!fim) throw new Error('Não achei a coluna "Custo individual" (fórmula SUMPRODUCT) na Base de produtos.');
  const cab = sh.getRange(2, 1, 1, sh.getLastColumn()).getValues()[0];
  let ultMat = COL_MAT - 1;
  for (let c = COL_MAT - 1; c < cab.length && String(cab[c]).trim(); c++) ultMat = c + 1;
  return { ini: 3, fim, mats: cab.slice(COL_MAT - 1, ultMat).map(s => String(s).trim()) };
}

/* Nunca deixa um problema aqui atrapalhar o envio de vendas/sincronização. */
function cadastrarNovosSeguro_(ss, extras) {
  try { return cadastrarNovos_(ss, extras); } catch (err) { console.error('cadastrarNovos_: ' + err.message); return []; }
}

/* Inclui na Base (e no Estoque) os produtos do app / da aba Vendas a cadastrar que ainda não estão lá. */
function cadastrarNovos_(ss, extras) {
  const sh = ss.getSheetByName(ABA_BASE);
  let base = base_(ss);
  const porIdBase = {};
  Object.keys(base).forEach(n => { porIdBase[idBase_(n)] = n; });
  const novos = [], vistos = {}, renomeados = {}, trocas = [];
  const add = (p) => {
    const nome = String(p.nome || '').trim();
    const k = nome.toLowerCase();
    if (!nome || vistos[k] || nomeNaBase_(base, nome)) return;
    const id = String(p.id || '');
    const antigo = porIdBase[id];
    if (antigo && !renomeados[id]) { // produto da Base renomeado no app: renomeia a linha em vez de criar outra
      renomeados[id] = 1;
      renomearProduto_(ss, antigo, nome);
      trocas.push(antigo + ' → ' + nome);
      base = base_(ss);
      return;
    }
    vistos[k] = 1; novos.push(nome);
  };
  (extras || []).forEach(add);
  const shP = ss.getSheetByName(TABELAS.produtos.aba);
  if (shP && shP.getLastRow() > 1) {
    shP.getRange(2, 1, shP.getLastRow() - 1, 8).getValues().forEach(r => { if (String(r[0]).trim() && !sim_(r[7])) add({ id: r[0], nome: r[1] }); });
  }
  const shC = ss.getSheetByName(ABA_A_CADASTRAR);
  if (shC && shC.getLastRow() > 1) shC.getRange(2, 4, shC.getLastRow() - 1, 1).getValues().forEach(r => add({ nome: r[0] }));
  if (!novos.length) return trocas;

  const b = blocoBase_(sh);
  const k = novos.length;

  // linha do Estoque que aponta para a última linha do bloco da Base (antes de inserir)
  const shE = ss.getSheetByName(ABA_ESTOQUE);
  let linhaE = 0;
  if (shE && shE.getLastRow() > 0) {
    const alvo = new RegExp("Base de produtos'?!\\$?A\\$?" + b.fim + '$');
    shE.getRange(1, 1, shE.getLastRow(), 1).getFormulas().forEach((r, i) => {
      if (alvo.test(String(r[0]).trim())) linhaE = i + 1;
    });
  }

  // Base: copia a linha de cima (formatos + fórmula de custo) e limpa nome e receita
  sh.insertRowsBefore(b.fim, k);
  const nc = sh.getMaxColumns();
  sh.getRange(b.fim - 1, 1, 1, nc).copyTo(sh.getRange(b.fim, 1, k, nc));
  sh.getRange(b.fim, COL_MAT, k, nc - COL_MAT + 1).clearContent();
  sh.getRange(b.fim, 1, k, 1).setValues(novos.map(n => [n]));

  // Estoque: mesma coisa na lista de produtos (as fórmulas apontam para as linhas novas da Base)
  if (linhaE > 1) {
    shE.insertRowsBefore(linhaE, k);
    const ncE = shE.getMaxColumns();
    shE.getRange(linhaE - 1, 1, 1, ncE).copyTo(shE.getRange(linhaE, 1, k, ncE));
    const f = shE.getRange(linhaE, 1, k, ncE).getFormulas();
    f.forEach((r, i) => r.forEach((x, j) => { if (!x) shE.getRange(linhaE + i, j + 1).clearContent(); })); // ex.: Ajuste
  }

  ajustarValidacoes_(ss, sh.getRange(b.ini, 1, b.fim + k - b.ini + 1, 1));
  SpreadsheetApp.flush();
  return novos.concat(trocas);
}

/* Fórmulas: o script escreve com vírgula; em planilhas pt-BR (e outras com vírgula decimal) o separador é ";". */
function f_(ss, formula) {
  const loc = String(ss.getSpreadsheetLocale() || 'en_US');
  if (/^(en|ja|zh|ko|th|he|iw|hi|ms|fil|tl)(_|$)/.test(loc)) return formula;
  let out = '', aspas = false;
  for (const ch of formula) { if (ch === '"') aspas = !aspas; out += (!aspas && ch === ',') ? ';' : ch; }
  return out;
}
function colLetra_(c) {
  let s = '';
  for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s;
  return s;
}
function idBase_(n) {
  return 'base-' + String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\W+/g, '-');
}

/* Troca o nome de um produto na Base e nas abas que guardam o nome (Vendas, Produção, Receitas). */
function renomearProduto_(ss, antigo, novo) {
  [[ABA_BASE, 1], [ABA_VENDAS, 4], [ABA_PRODUCAO, 2], [ABA_RECEITAS, 1]].forEach(([aba, col]) => {
    const s = ss.getSheetByName(aba);
    if (!s || s.getLastRow() < 1) return;
    s.getRange(1, col, s.getLastRow(), 1).createTextFinder(antigo).matchEntireCell(true).replaceAllWith(novo);
  });
}

/* Listas de seleção que usam os nomes da Base: garante que cubram a faixa nova. */
function ajustarValidacoes_(ss, faixa) {
  [[ABA_VENDAS, 4], [ABA_PRODUCAO, 2], [ABA_RECEITAS, 1]].forEach(([nome, col]) => {
    const s = ss.getSheetByName(nome);
    if (!s || s.getMaxRows() < 2) return;
    const regra = s.getRange(2, col).getDataValidation();
    if (!regra || regra.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) return;
    const args = regra.getCriteriaValues();
    if (!args[0] || args[0].getSheet().getName() !== ABA_BASE) return;
    const nova = regra.copy().requireValueInRange(faixa, args[1] !== false).build();
    s.getRange(2, col, s.getMaxRows() - 1, 1).setDataValidation(nova);
  });
}

/* ---------- Receitas ----------
 * Aba "Receitas": uma linha por material usado em cada produto.
 * Preencha "Rende quantos" (ex.: 1 folha rende 154 imãs) OU "Usa quantas" (ex.: 2 chaveiros por produto).
 * O script monta a grade de materiais da Base de produtos a partir dela. */
const CAB_RECEITAS = ['Produto', 'Material', 'Rende quantos produtos (com 1 unidade do material)',
  'OU usa quantas unidades do material (por produto)', 'Fração por produto', 'Custo no produto', 'Situação'];

function faixasA1_(ss) {
  const sh = ss.getSheetByName(ABA_BASE);
  const b = blocoBase_(sh);
  const fimMat = 2 + b.mats.length;
  return {
    b,
    prod: "'" + ABA_BASE + "'!$A$" + b.ini + ':$A$' + b.fim,
    mat: 'Materiais!$A$3:$A$' + fimMat,
    matTab: 'Materiais!$A$3:$D$' + fimMat,
  };
}

function criarReceitas_(ss) {
  const shB = ss.getSheetByName(ABA_BASE);
  const fx = faixasA1_(ss);
  const b = fx.b, nl = b.fim - b.ini + 1, nm = b.mats.length;
  const rg = shB.getRange(b.ini, 1, nl, COL_MAT - 1 + nm);
  const vals = rg.getValues(), forms = rg.getFormulas();
  const linhas = [];
  vals.forEach((r, i) => {
    const prod = String(r[0]).trim();
    if (!prod) return;
    for (let j = 0; j < nm; j++) {
      const c = COL_MAT - 1 + j, v = Number(r[c]);
      if (!v) continue;
      const m = String(forms[i][c]).replace(/\s/g, '').match(/^=1\/([\d.]+)$/);
      if (m) linhas.push([prod, b.mats[j], Number(m[1]), '']);
      else if (v < 1) linhas.push([prod, b.mats[j], Math.round(1e4 / v) / 1e4, '']);
      else linhas.push([prod, b.mats[j], '', v]);
    }
  });

  const sh = ss.insertSheet(ABA_RECEITAS);
  sh.getRange(1, 1, 1, CAB_RECEITAS.length).setValues([CAB_RECEITAS]).setFontWeight('bold')
    .setBackground('#ede9fe').setWrap(true).setVerticalAlignment('middle');
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 48);
  [170, 200, 150, 150, 90, 100, 210].forEach((w, i) => sh.setColumnWidth(i + 1, w));
  if (linhas.length) sh.getRange(2, 1, linhas.length, 4).setValues(linhas);
  const max = sh.getMaxRows();
  sh.getRange(2, 5, max - 1, 1).setNumberFormat('0.######');
  sh.getRange(2, 6, max - 1, 1).setNumberFormat('"R$" #,##0.00');
  sh.getRange('E2').setFormula(f_(ss, '=ARRAYFORMULA(IF(A2:A="","",IF(D2:D<>"",D2:D,IFERROR(1/C2:C,""))))'));
  sh.getRange('F2').setFormula(f_(ss, '=ARRAYFORMULA(IF(E2:E="","",E2:E*IFERROR(VLOOKUP(B2:B,' + fx.matTab + ',4,0),0)))'));
  sh.getRange('G2').setFormula(f_(ss, '=ARRAYFORMULA(IF(A2:A="","",IF(COUNTIF(' + fx.prod + ',A2:A)=0,"⚠ produto não está na Base",' +
    'IF(COUNTIF(' + fx.mat + ',B2:B)=0,"⚠ material não está na aba Materiais",IF((C2:C="")*(D2:D=""),"⚠ falta quanto rende/usa","✓")))))'));

  // listas de seleção
  const ruleProd = SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRange(fx.prod), true).setAllowInvalid(true).build();
  const ruleMat = SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRange(fx.mat), true).setAllowInvalid(true).build();
  sh.getRange(2, 1, max - 1, 1).setDataValidation(ruleProd);
  sh.getRange(2, 2, max - 1, 1).setDataValidation(ruleMat);

  // painel lateral
  sh.setColumnWidth(8, 24);
  sh.setColumnWidth(9, 220);
  sh.setColumnWidth(10, 24);
  sh.setColumnWidth(11, 360);
  sh.getRange('I1').setValue('⏳ Produtos sem receita').setFontWeight('bold').setBackground('#fde68a');
  sh.getRange('I2').setFormula(f_(ss, '=IFERROR(FILTER(' + fx.prod + ',' + fx.prod + '<>"",COUNTIF($A$2:$A,' + fx.prod + ')=0),"Nenhum 🎉")'));
  sh.getRange('K1').setValue('Como usar').setFontWeight('bold');
  sh.getRange('K2').setValue(
    'Uma linha para cada material de cada produto.\n\n' +
    '• "Rende quantos": quantos produtos saem de 1 unidade do material (1 Folha Paraná rende 154 imãs → 154).\n' +
    '• "OU usa quantas": quando o produto gasta 1 ou mais unidades inteiras (1 chaveiro acrílico por chaveiro → 1).\n' +
    'Preencha só uma das duas.\n\n' +
    'Ao editar, a grade de materiais da Base de produtos é atualizada sozinha (se não atualizar, use o menu PDV → Aplicar a aba Receitas na Base).\n\n' +
    'Produtos criados no app entram na Base sozinhos e aparecem aqui ao lado até ganharem receita.'
  ).setWrap(true).setVerticalAlignment('top');
  return { linhas: linhas.length };
}

/* Destaque de produto sem receita + aviso na grade da Base. */
function prepararBase_(ss, sh, b) {
  const formula = f_(ss, '=AND($A' + b.ini + '<>"",COUNTIF($' + colLetra_(COL_MAT) + b.ini + ':$' + colLetra_(COL_MAT + b.mats.length - 1) + b.ini + ',">0")=0)');
  const regras = sh.getConditionalFormatRules();
  const marca = '($A' + b.ini + '<>""'; // a planilha guarda a regra no idioma dela (ex.: =E($A3<>"";CONT.SE(…)))
  const tem = regras.some(r => { const c = r.getBooleanCondition(); return c && String(c.getCriteriaValues()[0]).replace(/\s/g, '').indexOf(marca) > 0; });
  if (!tem) {
    regras.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(formula).setBackground('#fde68a')
      .setRanges([sh.getRange(b.ini, 1, b.fim - b.ini + 1, 1)]).build());
    sh.setConditionalFormatRules(regras);
  }
  const desc = 'PDV: grade preenchida pela aba Receitas';
  if (!sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(p => p.getDescription() === desc)) {
    sh.getRange(b.ini, COL_MAT, b.fim - b.ini + 1, b.mats.length).protect().setDescription(desc).setWarningOnly(true);
  }
  sh.getRange(2, COL_MAT).setNote('A grade de materiais é preenchida pela aba Receitas. Edite lá: o que for mudado aqui direto é sobrescrito.');
}

/* Monta a grade de materiais da Base a partir da aba Receitas. */
function aplicarReceitas_(ss) {
  const shR = ss.getSheetByName(ABA_RECEITAS);
  if (!shR) return { linhas: 0, problemas: 0 };
  const shB = ss.getSheetByName(ABA_BASE);
  const b = blocoBase_(shB);
  const nl = b.fim - b.ini + 1, nm = b.mats.length;
  const nomes = shB.getRange(b.ini, 1, nl, 1).getValues().map(r => String(r[0]).trim().toLowerCase());
  const mats = b.mats.map(m => m.toLowerCase());
  const grade = nomes.map(() => mats.map(() => null)); // {soma, txt, n}
  let linhas = 0, problemas = 0;
  if (shR.getLastRow() >= 2) {
    shR.getRange(2, 1, shR.getLastRow() - 1, 4).getValues().forEach(r => {
      const p = String(r[0]).trim().toLowerCase(), m = String(r[1]).trim().toLowerCase();
      if (!p && !m) return;
      const i = nomes.indexOf(p), j = mats.indexOf(m);
      const rende = num_(r[2]), usa = num_(r[3]);
      if (i < 0 || j < 0 || (!(usa > 0) && !(rende > 0))) { problemas++; return; }
      const frac = usa > 0 ? usa : 1 / rende;
      const txt = usa > 0 ? usa : '=1/' + rende;
      const c = grade[i][j];
      grade[i][j] = c ? { soma: c.soma + frac, txt: c.soma + frac } : { soma: frac, txt };
      linhas++;
    });
  }
  shB.getRange(b.ini, COL_MAT, nl, nm).setValues(grade.map(r => r.map(c => (c ? c.txt : ''))));
  return { linhas, problemas };
}

/* ---------- Materiais ----------
 * Mesma ideia dos produtos: a aba Materiais (linhas), a grade da Base (colunas) e o Estoque (linhas)
 * precisam ter os materiais na MESMA ordem e dentro das faixas das fórmulas. O material novo é escrito
 * logo abaixo da lista; o script o coloca dentro da faixa nas três abas, na mesma posição. */
const ABA_MATERIAIS = 'Materiais';
const ABA_ENTRADAS = 'Entradas MP';

function blocoMateriais_(ss) {
  const shB = ss.getSheetByName(ABA_BASE);
  const b = blocoBase_(shB);
  const m = shB.getRange(b.ini, 2).getFormula().match(/Materiais!\$?D\$?(\d+):\$?D\$?(\d+)/);
  if (!m) throw new Error('Não achei a faixa da aba Materiais na fórmula de custo da Base.');
  const ini = Number(m[1]), fim = Number(m[2]);
  if (fim - ini + 1 !== b.mats.length) {
    throw new Error('A grade da Base tem ' + b.mats.length + ' materiais e a faixa da aba Materiais tem ' + (fim - ini + 1) + '.');
  }
  return { b, ini, fim };
}

function cadastrarMateriaisSeguro_(ss) {
  try { return cadastrarMateriais_(ss); } catch (err) { console.error('cadastrarMateriais_: ' + err.message); return []; }
}

/* Títulos dos materiais na grade da Base viram =Materiais!A3, A4… (renomear lá renomeia aqui). */
function prepararMateriais_(ss) {
  const bm = blocoMateriais_(ss);
  const shB = ss.getSheetByName(ABA_BASE);
  const nomes = ss.getSheetByName(ABA_MATERIAIS).getRange(bm.ini, 1, bm.fim - bm.ini + 1, 1).getValues()
    .map(r => String(r[0]).trim().toLowerCase());
  const igual = bm.b.mats.every((m, j) => m.toLowerCase() === nomes[j]);
  if (!igual) return false; // ordem diferente: não mexe (avisaria errado)
  shB.getRange(2, COL_MAT, 1, nomes.length).setFormulas([nomes.map((_, j) => '=' + ABA_MATERIAIS + '!A' + (bm.ini + j))]);
  return true;
}

/* Inclui os materiais escritos logo abaixo da lista da aba Materiais. Retorna os nomes. */
function cadastrarMateriais_(ss) {
  const shM = ss.getSheetByName(ABA_MATERIAIS);
  if (!shM) return [];
  const bm = blocoMateriais_(ss);
  const ult = Math.min(shM.getLastRow(), bm.fim + 20);
  if (ult <= bm.fim) return [];
  const ncM = shM.getLastColumn();
  const existentes = shM.getRange(bm.ini, 1, bm.fim - bm.ini + 1, 1).getValues().map(r => String(r[0]).trim().toLowerCase());
  const abaixo = shM.getRange(bm.fim + 1, 1, ult - bm.fim, ncM).getValues();
  const novos = [], linhas = [];
  abaixo.forEach((r, i) => {
    const nome = String(r[0]).trim();
    if (!nome || existentes.indexOf(nome.toLowerCase()) >= 0 || novos.some(n => n[0].toLowerCase() === nome.toLowerCase())) return;
    r[0] = nome; novos.push(r); linhas.push(bm.fim + 1 + i);
  });
  if (!novos.length) return [];
  const k = novos.length, b = bm.b, nm = b.mats.length;

  // linha do Estoque que mostra o último material (antes de inserir)
  const shE = ss.getSheetByName(ABA_ESTOQUE);
  let linhaE = 0;
  if (shE && shE.getLastRow() > 0) {
    const alvo = new RegExp('^=' + ABA_MATERIAIS + '!\\$?A\\$?' + bm.fim + '$');
    shE.getRange(1, 1, shE.getLastRow(), 1).getFormulas().forEach((r, i) => { if (alvo.test(String(r[0]).trim())) linhaE = i + 1; });
  }

  // 1) Materiais: tira as linhas escritas embaixo e põe dentro da faixa (antes do último material)
  linhas.slice().reverse().forEach(l => shM.deleteRow(l));
  shM.insertRowsBefore(bm.fim, k);
  const modelo = shM.getRange(bm.fim - 1, 1, 1, ncM);
  modelo.copyTo(shM.getRange(bm.fim, 1, k, ncM));
  const fModelo = modelo.getFormulas()[0];
  novos.forEach((r, i) => {
    for (let c = 0; c < ncM; c++) if (!fModelo[c]) shM.getRange(bm.fim + i, c + 1).setValue(r[c]);
  });

  // 2) Base: coluna nova na grade, na mesma posição (antes da coluna do último material)
  const shB = ss.getSheetByName(ABA_BASE);
  const colFim = COL_MAT + nm - 1;
  shB.insertColumnsBefore(colFim, k);
  const maxR = shB.getMaxRows();
  shB.getRange(1, colFim - 1, maxR, 1).copyTo(shB.getRange(1, colFim, maxR, k), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  shB.getRange(2, colFim, 1, k).setFormulas([novos.map((_, i) => '=' + ABA_MATERIAIS + '!A' + (bm.fim + i))]);

  // 3) Estoque: linha nova na lista de matéria prima
  if (linhaE > 1) {
    shE.insertRowsBefore(linhaE, k);
    const ncE = shE.getMaxColumns();
    shE.getRange(linhaE - 1, 1, 1, ncE).copyTo(shE.getRange(linhaE, 1, k, ncE));
    const f = shE.getRange(linhaE, 1, k, ncE).getFormulas();
    f.forEach((r, i) => r.forEach((x, j) => { if (!x) shE.getRange(linhaE + i, j + 1).clearContent(); })); // ex.: Mínimo
  }

  // 4) listas de seleção de material
  const faixa = shM.getRange(bm.ini, 1, bm.fim + k - bm.ini + 1, 1);
  ajustarValidacoesDe_(ss, [[ABA_ENTRADAS, 2], [ABA_RECEITAS, 2]], ABA_MATERIAIS, faixa);
  SpreadsheetApp.flush();
  return novos.map(r => r[0]);
}

/* Nome de material mudado na aba Materiais: atualiza Receitas e Entradas MP (e o título da grade, se for texto). */
function renomeouMaterial_(e) {
  try {
    if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1 || e.range.getColumn() !== 1) return;
    const antigo = String(e.oldValue || '').trim(), novo = String(e.value || '').trim();
    if (!antigo || !novo || antigo === novo) return;
    const ss = e.source, bm = blocoMateriais_(ss), row = e.range.getRow();
    if (row < bm.ini || row > bm.fim) return;
    [[ABA_RECEITAS, 2], [ABA_ENTRADAS, 2]].forEach(([aba, col]) => {
      const s = ss.getSheetByName(aba);
      if (s && s.getLastRow() > 0) s.getRange(1, col, s.getLastRow(), 1).createTextFinder(antigo).matchEntireCell(true).replaceAllWith(novo);
    });
    const cab = ss.getSheetByName(ABA_BASE).getRange(2, COL_MAT + row - bm.ini);
    if (!cab.getFormula()) cab.setValue(novo);
  } catch (err) { console.error('renomeouMaterial_: ' + err.message); }
}

function ajustarValidacoesDe_(ss, alvos, abaOrigem, faixa) {
  alvos.forEach(([nome, col]) => {
    const s = ss.getSheetByName(nome);
    if (!s || s.getMaxRows() < 2) return;
    const regra = s.getRange(2, col).getDataValidation();
    if (!regra || regra.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) return;
    const args = regra.getCriteriaValues();
    if (!args[0] || args[0].getSheet().getName() !== abaOrigem) return;
    s.getRange(2, col, s.getMaxRows() - 1, 1).setDataValidation(regra.copy().requireValueInRange(faixa, args[1] !== false).build());
  });
}

/* A coluna Total da aba Vendas estava sem fórmula: volta a ser calculada (Quantidade × Preço). */
function corrigirTotalVendas_(ss) {
  const sh = ss.getSheetByName(ABA_VENDAS);
  if (!sh || sh.getRange('G1').getFormula()) return false;
  const ult = Math.max(sh.getLastRow(), 2);
  const g = sh.getRange(2, 7, ult - 1, 1);
  if (g.getFormulas().some(r => r[0]) || g.getValues().some(r => r[0] !== '')) return false; // tem algo escrito: não mexe
  sh.getRange('G1').setFormula(f_(ss, '={"Total";ARRAYFORMULA(IF(E2:E="","",E2:E*F2:F))}'));
  sh.getRange(2, 7, sh.getMaxRows() - 1, 1).setNumberFormat('"R$" #,##0.00');
  return true;
}

/* ---------- Sinalização: onde escrever ----------
 * Títulos: verde ✏️ = escreva; cinza 🔒 = automático; laranja 🤖 = preenchido pelo app.
 * Colunas cinza/laranja ganham proteção "só aviso": quem tentar editar recebe uma confirmação. */
const SINAL = {
  e: { cor: '#2e7d32', nota: '✏️ Pode escrever aqui.' },
  l: { cor: '#80868b', nota: '🔒 Automático (fórmula ou script). Não escreva aqui: o valor é calculado sozinho.' },
  a: { cor: '#e37400', nota: '🤖 Preenchido pelo app. Só mexa para corrigir algum erro.' },
};

function sinalizar_(ss) {
  ss.getSheets().forEach(sh => sh.getProtections(SpreadsheetApp.ProtectionType.RANGE)
    .forEach(p => { if (/^PDV/.test(p.getDescription())) p.remove(); }));

  const blocos = [];
  const add = (aba, cab, ate, cols, notas) => blocos.push({ aba, cab, ate, cols, notas: notas || {} });
  const shB = ss.getSheetByName(ABA_BASE);
  if (shB) {
    const b = blocoBase_(shB);
    const notas = { 0: '🤖 Os produtos entram aqui sozinhos quando são criados no app. Para renomear, renomeie no app.' };
    for (let j = 2; j < 2 + b.mats.length; j++) notas[j] = '🔒 Grade preenchida pela aba Receitas: escreva a receita lá. O nome do material vem da aba Materiais.';
    add(ABA_BASE, 2, b.fim, 'al' + 'l'.repeat(b.mats.length), notas);
  }
  add(ABA_MATERIAIS, 2, 0, 'eeele-e', {
    0: '✏️ Material novo: escreva na primeira linha vazia logo abaixo da lista e use PDV → Incluir materiais novos (ou só sincronize o app). Para renomear um material, mude o nome aqui.',
    2: '✏️ Quanto custou o pacote inteiro.', 6: '✏️ Quantas unidades vêm no pacote.' });
  const shE = ss.getSheetByName(ABA_ESTOQUE);
  if (shE) {
    const colA = shE.getRange(1, 1, shE.getLastRow(), 1).getValues().map(r => String(r[0]).trim());
    const hMat = colA.indexOf('Material') + 1, hProd = colA.indexOf('Produto') + 1;
    if (hMat) add(ABA_ESTOQUE, hMat, hProd ? hProd - 3 : 0, 'lllllllell', { 7: '✏️ Abaixo disso o status fica amarelo (🟡 Baixo).' });
    if (hProd) add(ABA_ESTOQUE, hProd, 0, 'lllllllle', { 8: '✏️ Estoque inicial ou perdas (use número negativo para perdas).' });
  }
  add(ABA_ENTRADAS, 1, 0, 'eeeelee');
  add(ABA_PRODUCAO, 1, 0, 'eeee');
  add(ABA_VENDAS, 1, 0, 'aaaaaalaaa', { 6: '🔒 Calculado: Quantidade × Preço unitário.' });
  add(ABA_A_CADASTRAR, 1, 0, 'aaaaaaaaaaa');
  add(ABA_RECEITAS, 1, 0, 'eeeelll-l', { 8: '🔒 Lista automática dos produtos que ainda não têm receita.' });
  add(TABELAS.produtos.aba, 1, 0, 'leeeellee', { 5: '🔒 Calculado pelo script.' });
  add(TABELAS.combos.aba, 1, 0, 'leeeele');
  add(TABELAS.encomendas.aba, 1, 0, 'leeeeeeeleelle');

  blocos.forEach(bl => {
    const sh = ss.getSheetByName(bl.aba);
    if (!sh) return;
    const n = bl.cols.length, ate = bl.ate || sh.getMaxRows();
    const cab = sh.getRange(bl.cab, 1, 1, n);
    const fundos = cab.getBackgrounds()[0], letras = cab.getFontColors()[0], notas = cab.getNotes()[0];
    for (let j = 0; j < n; j++) {
      const s = SINAL[bl.cols[j]];
      if (!s) continue;
      fundos[j] = s.cor; letras[j] = '#ffffff'; notas[j] = bl.notas[j] || s.nota;
    }
    cab.setBackgrounds([fundos]).setFontColors([letras]).setNotes([notas]).setFontWeight('bold');
    // proteção "só aviso" nas colunas cinza/laranja, juntando colunas vizinhas
    for (let j = 0; j < n;) {
      if (bl.cols[j] !== 'l' && bl.cols[j] !== 'a') { j++; continue; }
      let k = j;
      while (k + 1 < n && (bl.cols[k + 1] === 'l' || bl.cols[k + 1] === 'a')) k++;
      sh.getRange(bl.cab, j + 1, ate - bl.cab + 1, k - j + 1).protect()
        .setDescription('PDV🔒 ' + bl.aba + ' — automático').setWarningOnly(true);
      j = k + 1;
    }
  });
  legenda_(ss);
}

function legenda_(ss) {
  const sh = ss.getSheetByName('Como usar');
  if (!sh) return;
  const TIT = '🎨 Cores dos títulos das colunas';
  if (sh.getRange(1, 2, 12, 1).getValues().some(r => r[0] === TIT)) return;
  sh.insertRowsBefore(1, 7);
  sh.getRange(2, 2).setValue(TIT).setFontWeight('bold');
  const linhas = [
    ['✏️ Verde', 'Pode escrever. É aqui que vocês preenchem as informações.', SINAL.e.cor],
    ['🔒 Cinza', 'Automático (fórmula ou script). Não escreva: se tentar, a planilha pergunta se tem certeza.', SINAL.l.cor],
    ['🤖 Laranja', 'Preenchido pelo app. Só mexa para corrigir algum erro.', SINAL.a.cor],
    ['💬 Dica', 'Passe o mouse em cima de um título: cada um tem uma notinha explicando o que vai ali.', null],
  ];
  linhas.forEach((l, i) => {
    sh.getRange(3 + i, 2, 1, 2).setValues([[l[0], l[1]]]).setWrap(true);
    if (l[2]) sh.getRange(3 + i, 2).setBackground(l[2]).setFontColor('#ffffff').setFontWeight('bold');
  });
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
      ? Object.keys(ctx.base).map(n => ({ id: idBase_(n), nome: n, preco: 0, ativo: true, atualizado: 1 }))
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
