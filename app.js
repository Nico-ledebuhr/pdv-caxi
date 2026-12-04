'use strict';

/* ================= Dados iniciais (da planilha "Base de produtos") ================= */
const PRODUTOS_INICIAIS = [
  ['Imã', 0.47], ['Quadrito', 0.57], ['Porta Chaves', 2.65], ['Marca Páginas Magnético', 0.39],
  ['Botton', 0.94], ['Estojo Fabricado', 0], ['Estojo Comprado', 4.08], ['Ecobag Fabricada', 0],
  ['Ecobag Comprada', 7.54], ['Caneca', 8.47], ['Isqueiro', 1.20], ['Cinzeiro', 3.99],
  ['Kit de Adesivos', 0.35], ['Chaveiro redondo', 1.48], ['Chaveiro quadrado', 0.98],
  ['Porta Polaroid', 0], ['Pagitô', 0], ['Cachepô', 0.68],
];
const PAGAMENTOS = ['Pix', 'Dinheiro', 'Crédito', 'Débito'];

/* ================= Armazenamento ================= */
const store = {
  get(k, def) {
    try { const v = localStorage.getItem('pdv.' + k); return v ? JSON.parse(v) : def; }
    catch { return def; }
  },
  set(k, v) {
    try { localStorage.setItem('pdv.' + k, JSON.stringify(v)); }
    catch (e) { toast('Não consegui salvar: ' + e.message, true); }
  },
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let produtos = store.get('produtos', null);
if (!produtos) {
  produtos = PRODUTOS_INICIAIS.map(([nome, custo], i) => ({ id: uid() + i, nome, preco: 0, custo, ativo: true }));
  store.set('produtos', produtos);
}
let vendas = store.get('vendas', []);
let cfg = store.get('cfg', { local: '', cidade: '', url: '', token: '', pagamento: 'Pix' });
let carrinho = store.get('carrinho', []); // [{pid, nome, qtd, preco}]

const salvarProdutos = () => store.set('produtos', produtos);
const salvarVendas = () => store.set('vendas', vendas);
const salvarCfg = () => store.set('cfg', cfg);
const salvarCarrinho = () => store.set('carrinho', carrinho);

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ================= Utilidades ================= */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num2 = (v) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cent = (v) => Math.round((Number(v) || 0) * 100) / 100;
function parseValor(s) {
  s = String(s ?? '').trim().replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isFinite(n) ? cent(n) : 0;
}
function hojeISO(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
const dataBR = (iso) => iso.split('-').reverse().join('/');
const totalVenda = (v) => cent(v.itens.reduce((s, i) => s + i.qtd * i.preco, 0));
const obsVenda = (v) => [v.pagamento, v.obs].filter(Boolean).join(' · ');

let toastTimer;
function toast(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('erro', erro);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), erro ? Math.max(4500, msg.length * 60) : 2200);
}

/* ================= Navegação ================= */
let abaAtual = 'vender';
function irPara(aba) {
  abaAtual = aba;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === aba));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + aba));
  $('#cartbar').hidden = aba !== 'vender';
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.tab)));

/* ================= Render ================= */
function render() {
  renderTopo();
  renderBadge();
  if (abaAtual === 'vender') { renderGrid(); renderCartbar(); }
  if (abaAtual === 'vendas') renderVendas();
  if (abaAtual === 'produtos') renderProdutos();
  if (abaAtual === 'exportar') renderExportar();
}

function renderTopo() {
  const btn = $('#btn-local');
  const txt = cfg.local ? cfg.local + (cfg.cidade ? ' · ' + cfg.cidade : '') : 'Definir feira';
  $('#local-label').textContent = '📍 ' + txt;
  btn.classList.toggle('vazio', !cfg.local);
}

function renderBadge() {
  const n = vendas.filter((v) => !v.exportado).length;
  const b = $('#badge-pend');
  b.hidden = n === 0;
  b.textContent = n;
}

function qtdNoCarrinho(pid) {
  const it = carrinho.find((i) => i.pid === pid);
  return it ? it.qtd : 0;
}

function renderGrid() {
  const termo = $('#busca').value.trim().toLowerCase();
  const lista = produtos.filter((p) => p.ativo && (!termo || p.nome.toLowerCase().includes(termo)));
  if (!lista.length) {
    $('#grid').innerHTML = `<div class="vazio-msg">${termo ? 'Nenhum produto encontrado.' : 'Nenhum produto ativo. Cadastre na aba Produtos.'}</div>`;
    return;
  }
  $('#grid').innerHTML = lista.map((p) => {
    const q = qtdNoCarrinho(p.id);
    return `<div class="tile${q ? ' in-cart' : ''}" data-action="add" data-id="${p.id}" role="button" tabindex="0">
      <div class="nome">${esc(p.nome)}</div>
      ${p.preco > 0 ? `<div class="preco">${brl(p.preco)}</div>` : `<div class="preco sem">sem preço</div>`}
      ${q ? `<span class="qtd">${q}</span><button class="menos" data-action="sub" data-id="${p.id}" aria-label="Tirar um">−</button>` : ''}
    </div>`;
  }).join('');
}

function renderCartbar() {
  const itens = carrinho.reduce((s, i) => s + i.qtd, 0);
  const total = cent(carrinho.reduce((s, i) => s + i.qtd * i.preco, 0));
  $('#cart-total').textContent = brl(total);
  $('#cart-qtd').textContent = itens ? `${itens} ${itens === 1 ? 'item' : 'itens'}` : 'Carrinho vazio';
  $('#btn-checkout').disabled = !itens;
}

/* ----- Vendas ----- */
let filtroData = hojeISO();
function renderVendas() {
  const inp = $('#filtro-data');
  inp.value = filtroData || '';
  $('#btn-todos').classList.toggle('primary', !filtroData);
  const lista = vendas.filter((v) => !filtroData || v.data === filtroData).sort((a, b) => b.ts.localeCompare(a.ts));

  if (!lista.length) {
    $('#resumo').innerHTML = '';
    $('#lista-vendas').innerHTML = `<div class="vazio-msg">Nenhuma venda ${filtroData ? 'neste dia' : 'registrada'}.</div>`;
    return;
  }

  let total = 0, itens = 0, custo = 0;
  const porPag = {}, porProd = {};
  const custoDe = Object.fromEntries(produtos.map((p) => [p.nome, p.custo || 0]));
  for (const v of lista) {
    const t = totalVenda(v);
    total += t;
    porPag[v.pagamento || '—'] = (porPag[v.pagamento || '—'] || 0) + t;
    for (const i of v.itens) {
      itens += i.qtd;
      custo += i.qtd * (custoDe[i.nome] || 0);
      const pp = porProd[i.nome] || (porProd[i.nome] = { qtd: 0, valor: 0 });
      pp.qtd += i.qtd; pp.valor += i.qtd * i.preco;
    }
  }

  $('#resumo').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="lbl">Faturado</div><div class="val">${brl(total)}</div></div>
      <div class="kpi"><div class="lbl">Vendas</div><div class="val">${lista.length}</div></div>
      <div class="kpi"><div class="lbl">Itens</div><div class="val">${itens}</div></div>
    </div>
    <div class="card">
      <table class="tabela">
        <tr><th>Pagamento</th><th class="num">Valor</th></tr>
        ${Object.entries(porPag).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${brl(v)}</td></tr>`).join('')}
      </table>
    </div>
    <div class="card">
      <table class="tabela">
        <tr><th>Produto</th><th class="num">Qtd</th><th class="num">Valor</th></tr>
        ${Object.entries(porProd).sort((a, b) => b[1].valor - a[1].valor).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.qtd}</td><td class="num">${brl(v.valor)}</td></tr>`).join('')}
        <tr><td><b>Lucro estimado</b><br><span class="hint">faturado − custo dos materiais</span></td><td></td><td class="num"><b>${brl(total - custo)}</b></td></tr>
      </table>
    </div>`;

  $('#lista-vendas').innerHTML = lista.map((v) => {
    const hora = new Date(v.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `<div class="card venda">
      <div class="venda-head">
        <b>${brl(totalVenda(v))}</b>
        <span class="tag ${v.exportado ? 'ok' : 'pend'}">${v.exportado ? 'exportada' : 'pendente'}</span>
      </div>
      <div class="meta">${filtroData ? '' : dataBR(v.data) + ' '}${hora} · ${esc(v.pagamento || '')} · ${esc(v.local)}${v.cidade ? ' / ' + esc(v.cidade) : ''}</div>
      <ul>${v.itens.map((i) => `<li>${i.qtd}× ${esc(i.nome)} — ${brl(i.preco)}</li>`).join('')}</ul>
      ${v.obs ? `<div class="meta">Obs: ${esc(v.obs)}</div>` : ''}
      <div class="row gap" style="justify-content:flex-end">
        <button class="btn small danger" data-action="excluir-venda" data-id="${v.id}">Excluir</button>
      </div>
    </div>`;
  }).join('');
}

/* ----- Produtos ----- */
function renderProdutos() {
  if (!produtos.length) {
    $('#lista-produtos').innerHTML = '<div class="vazio-msg">Nenhum produto cadastrado.</div>';
    return;
  }
  $('#lista-produtos').innerHTML = produtos.map((p) => `
    <div class="card prod-row${p.ativo ? '' : ' inativo'}" data-action="editar-produto" data-id="${p.id}">
      <div>
        <div><b>${esc(p.nome)}</b></div>
        <div class="sub">custo ${brl(p.custo)}${p.preco > 0 ? ' · margem ' + brl(p.preco - (p.custo || 0)) : ''}${p.ativo ? '' : ' · oculto'}</div>
      </div>
      <div class="num">${p.preco > 0 ? `<b>${brl(p.preco)}</b>` : '<span class="tag pend">sem preço</span>'}</div>
    </div>`).join('');
}

/* ----- Exportar ----- */
let scriptCarregado = false;
function renderExportar() {
  const pend = vendas.filter((v) => !v.exportado);
  const linhas = pend.reduce((s, v) => s + v.itens.length, 0);
  $('#pendentes-info').textContent = pend.length
    ? `${pend.length} ${pend.length === 1 ? 'venda pendente' : 'vendas pendentes'} (${linhas} ${linhas === 1 ? 'linha' : 'linhas'})`
    : 'Tudo exportado ✔';
  $('#cfg-url').value = cfg.url || '';
  $('#cfg-token').value = cfg.token || '';
  if (!scriptCarregado) {
    scriptCarregado = true;
    fetch('apps-script.gs').then((r) => r.text()).then((t) => { $('#script-code').value = t; }).catch(() => {});
  }
}

/* ================= Carrinho ================= */
function addAoCarrinho(pid, delta) {
  const p = produtos.find((x) => x.id === pid);
  if (!p) return;
  let it = carrinho.find((i) => i.pid === pid);
  if (!it && delta > 0) { it = { pid, nome: p.nome, qtd: 0, preco: p.preco }; carrinho.push(it); }
  if (!it) return;
  it.qtd += delta;
  if (it.qtd <= 0) carrinho = carrinho.filter((i) => i !== it);
  salvarCarrinho();
  if (delta > 0 && navigator.vibrate) navigator.vibrate(15);
  renderGrid(); renderCartbar();
}

let pagamentoSel = cfg.pagamento || 'Pix';
function renderCheckout() {
  if (!carrinho.length) { $('#dlg-checkout').close(); renderGrid(); renderCartbar(); return; }
  $('#cart-itens').innerHTML = carrinho.map((i, idx) => `
    <div class="item">
      <div>
        <div class="nome">${esc(i.nome)}</div>
        <label class="preco-in">R$ <input type="text" inputmode="decimal" data-preco="${idx}" value="${i.preco ? num2(i.preco) : ''}" placeholder="preço" class="${i.preco ? '' : 'sem'}"> cada</label>
      </div>
      <div class="stepper">
        <button type="button" data-action="ck-menos" data-idx="${idx}" aria-label="Menos">−</button>
        <span>${i.qtd}</span>
        <button type="button" data-action="ck-mais" data-idx="${idx}" aria-label="Mais">+</button>
      </div>
      <div class="sub" data-sub="${idx}"></div>
      <div class="subtotal" data-subtotal="${idx}">${brl(i.qtd * i.preco)}</div>
    </div>`).join('');
  $('#pagamentos').innerHTML = PAGAMENTOS.map((p) => `<button type="button" data-action="pag" data-pag="${p}" class="${p === pagamentoSel ? 'on' : ''}">${p}</button>`).join('');
  $('#troco-box').hidden = pagamentoSel !== 'Dinheiro';
  atualizarTotais();
}
function atualizarTotais() {
  const total = cent(carrinho.reduce((s, i) => s + i.qtd * i.preco, 0));
  $('#ck-total').textContent = brl(total);
  carrinho.forEach((i, idx) => {
    const el = document.querySelector(`[data-subtotal="${idx}"]`);
    if (el) el.textContent = brl(i.qtd * i.preco);
  });
  const rec = parseValor($('#recebido').value);
  const troco = rec - total;
  $('#troco').textContent = rec ? (troco >= 0 ? brl(troco) : 'faltam ' + brl(-troco)) : '—';
  $('#troco').style.color = rec && troco < 0 ? 'var(--danger)' : '';
  renderCartbar();
}

$('#cart-itens').addEventListener('input', (e) => {
  const idx = e.target.dataset.preco;
  if (idx === undefined) return;
  carrinho[idx].preco = parseValor(e.target.value);
  e.target.classList.toggle('sem', !carrinho[idx].preco);
  salvarCarrinho();
  atualizarTotais();
});
$('#recebido').addEventListener('input', atualizarTotais);

function confirmarVenda() {
  if (!carrinho.length) return;
  if (!cfg.local) { toast('Defina a feira/local antes de vender.', true); abrirLocal(); return; }
  const semPreco = carrinho.find((i) => !(i.preco > 0));
  if (semPreco && !confirm(`"${semPreco.nome}" está sem preço (R$ 0,00). Registrar assim mesmo?`)) return;

  const agora = new Date();
  const venda = {
    id: uid(),
    ts: agora.toISOString(),
    data: hojeISO(agora),
    local: cfg.local,
    cidade: cfg.cidade || '',
    pagamento: pagamentoSel,
    obs: $('#obs').value.trim(),
    itens: carrinho.map((i) => ({ nome: i.nome, qtd: i.qtd, preco: cent(i.preco) })),
    exportado: false,
  };
  vendas.push(venda);
  salvarVendas();

  // lembra preço digitado para produtos que estavam sem preço
  let mudou = false;
  for (const i of carrinho) {
    const p = produtos.find((x) => x.id === i.pid);
    if (p && !(p.preco > 0) && i.preco > 0) { p.preco = i.preco; mudou = true; }
  }
  if (mudou) salvarProdutos();

  cfg.pagamento = pagamentoSel; salvarCfg();
  carrinho = []; salvarCarrinho();
  $('#obs').value = ''; $('#recebido').value = '';
  $('#dlg-checkout').close();
  toast(`Venda registrada: ${brl(totalVenda(venda))}`);
  render();
}

/* ================= Local ================= */
function abrirLocal() {
  const locais = [...new Set(vendas.map((v) => v.local).filter(Boolean))];
  const cidades = [...new Set(vendas.map((v) => v.cidade).filter(Boolean))];
  $('#dl-locais').innerHTML = locais.map((l) => `<option value="${esc(l)}">`).join('');
  $('#dl-cidades').innerHTML = cidades.map((l) => `<option value="${esc(l)}">`).join('');
  $('#in-local').value = cfg.local || '';
  $('#in-cidade').value = cfg.cidade || '';
  $('#dlg-local').showModal();
}
$('#form-local').addEventListener('submit', () => {
  cfg.local = $('#in-local').value.trim();
  cfg.cidade = $('#in-cidade').value.trim();
  salvarCfg();
  renderTopo();
});

/* ================= Produtos (edição) ================= */
let prodEditando = null;
function abrirProduto(id) {
  prodEditando = id ? produtos.find((p) => p.id === id) : null;
  $('#prod-titulo').textContent = prodEditando ? 'Editar produto' : 'Novo produto';
  $('#p-nome').value = prodEditando?.nome || '';
  $('#p-preco').value = prodEditando?.preco ? num2(prodEditando.preco) : '';
  $('#p-custo').value = prodEditando?.custo ? num2(prodEditando.custo) : '';
  $('#p-ativo').checked = prodEditando ? prodEditando.ativo : true;
  $('#btn-del-prod').hidden = !prodEditando;
  $('#dlg-produto').showModal();
}
$('#form-produto').addEventListener('submit', (e) => {
  const nome = $('#p-nome').value.trim();
  if (!nome) { e.preventDefault(); return; }
  const dup = produtos.find((p) => p.nome.toLowerCase() === nome.toLowerCase() && p !== prodEditando);
  if (dup) { e.preventDefault(); toast('Já existe um produto com esse nome.', true); return; }
  const dados = { nome, preco: parseValor($('#p-preco').value), custo: parseValor($('#p-custo').value), ativo: $('#p-ativo').checked };
  if (prodEditando) {
    Object.assign(prodEditando, dados);
    carrinho.forEach((i) => { if (i.pid === prodEditando.id) i.nome = nome; });
    salvarCarrinho();
  } else {
    produtos.push({ id: uid(), ...dados });
  }
  salvarProdutos();
  render();
  toast('Produto salvo');
});

/* ================= Exportação ================= */
function linhasDe(lista) {
  const out = [];
  for (const v of lista.slice().sort((a, b) => a.ts.localeCompare(b.ts))) {
    for (const i of v.itens) {
      out.push({ venda: v.id, data: v.data, local: v.local, cidade: v.cidade, produto: i.nome, qtd: i.qtd, preco: i.preco, obs: obsVenda(v) });
    }
  }
  return out;
}

function baixarArquivo(nome, conteudo, tipo) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function gerarCSV(lista, nomeArq) {
  if (!lista.length) { toast('Nenhuma venda para exportar.'); return; }
  const q = (s) => {
    s = String(s ?? '');
    return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const cab = ['Data', 'Feira / Local', 'Cidade', 'Produto', 'Quantidade', 'Preço unitário', 'Total', 'Observação'];
  const linhas = linhasDe(lista).map((l) => [dataBR(l.data), l.local, l.cidade, l.produto, l.qtd, num2(l.preco), num2(l.qtd * l.preco), l.obs].map(q).join(';'));
  baixarArquivo(nomeArq, '﻿' + [cab.join(';'), ...linhas].join('\r\n'), 'text/csv;charset=utf-8');
  toast('CSV gerado');
}

function msgErro(e) {
  if (e && (e.message === 'Failed to fetch' || e.name === 'TypeError')) {
    if (!navigator.onLine) return 'Sem internet agora.';
    return 'A planilha não respondeu. Confira na implantação: "Quem pode acessar" = Qualquer pessoa, e use a URL que termina em /exec. Toque em "Abrir URL" para ver o que o Google mostra.';
  }
  return e.message;
}

async function chamarScript(payload) {
  if (!cfg.url) throw new Error('Configure a URL do Apps Script primeiro.');
  if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec(\?.*)?$/.test(cfg.url)) {
    throw new Error('A URL precisa ser a do "App da Web" e terminar em /exec (não a do editor, que termina em /edit).');
  }
  const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ token: cfg.token, ...payload }) });
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { throw new Error('Resposta inesperada do script. Confira a URL e se a implantação está como "Qualquer pessoa".'); }
  if (!j.ok) throw new Error(j.erro || 'Erro no script');
  return j;
}

let enviando = false;
async function enviarPendentes() {
  if (enviando) return;
  const pend = vendas.filter((v) => !v.exportado);
  if (!pend.length) { toast('Nada pendente.'); return; }
  if (!navigator.onLine) { toast('Sem internet agora. As vendas continuam guardadas.', true); return; }
  enviando = true;
  const btn = document.querySelector('[data-action="enviar"]');
  btn.disabled = true; btn.textContent = 'Enviando…';
  try {
    const j = await chamarScript({ acao: 'vendas', linhas: linhasDe(pend) });
    const ok = new Set(j.vendas || pend.map((v) => v.id));
    vendas.forEach((v) => { if (ok.has(v.id)) v.exportado = true; });
    salvarVendas();
    toast(`Enviado! ${j.inseridas} ${j.inseridas === 1 ? 'linha' : 'linhas'} na aba Vendas.`);
  } catch (e) {
    toast(msgErro(e), true);
  } finally {
    enviando = false;
    btn.disabled = false; btn.textContent = 'Enviar pendentes para a planilha';
    render();
  }
}

async function syncProdutos() {
  try {
    toast('Buscando produtos…');
    const j = await chamarScript({ acao: 'produtos' });
    let novos = 0, atual = 0;
    for (const sp of j.produtos || []) {
      const p = produtos.find((x) => x.nome.toLowerCase() === sp.nome.toLowerCase());
      if (p) { if (sp.custo !== undefined && p.custo !== cent(sp.custo)) { p.custo = cent(sp.custo); atual++; } }
      else { produtos.push({ id: uid(), nome: sp.nome, preco: 0, custo: cent(sp.custo), ativo: true }); novos++; }
    }
    salvarProdutos(); render();
    toast(`${novos} novo(s), ${atual} custo(s) atualizado(s).`);
  } catch (e) {
    toast(msgErro(e), true);
  }
}

/* ================= Ações (delegação) ================= */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  switch (a) {
    case 'add': addAoCarrinho(id, 1); break;
    case 'sub': e.stopPropagation(); addAoCarrinho(id, -1); break;
    case 'abrir-checkout': renderCheckout(); $('#dlg-checkout').showModal(); break;
    case 'ck-mais': case 'ck-menos': {
      const it = carrinho[el.dataset.idx];
      it.qtd += a === 'ck-mais' ? 1 : -1;
      if (it.qtd <= 0) carrinho.splice(el.dataset.idx, 1);
      salvarCarrinho(); renderCheckout(); break;
    }
    case 'pag': pagamentoSel = el.dataset.pag; renderCheckout(); break;
    case 'limpar-carrinho':
      if (confirm('Esvaziar o carrinho?')) { carrinho = []; salvarCarrinho(); $('#dlg-checkout').close(); render(); }
      break;
    case 'confirmar-venda': confirmarVenda(); break;
    case 'fechar-dialog': el.closest('dialog').close(); render(); break;
    case 'edit-local': abrirLocal(); break;
    case 'dia-todos': filtroData = filtroData ? '' : hojeISO(); renderVendas(); break;
    case 'excluir-venda': {
      const v = vendas.find((x) => x.id === id);
      if (!v) break;
      const aviso = v.exportado ? '\n\nAtenção: ela já foi enviada à planilha, apague lá também.' : '';
      if (confirm(`Excluir a venda de ${brl(totalVenda(v))}?${aviso}`)) {
        vendas = vendas.filter((x) => x.id !== id); salvarVendas(); render(); toast('Venda excluída');
      }
      break;
    }
    case 'novo-produto': abrirProduto(null); break;
    case 'editar-produto': abrirProduto(id); break;
    case 'excluir-produto':
      if (prodEditando && confirm(`Excluir "${prodEditando.nome}"? As vendas antigas não são afetadas.`)) {
        produtos = produtos.filter((p) => p !== prodEditando);
        carrinho = carrinho.filter((i) => i.pid !== prodEditando.id);
        salvarProdutos(); salvarCarrinho();
        $('#dlg-produto').close(); render();
      }
      break;
    case 'sync-produtos': syncProdutos(); break;
    case 'enviar': enviarPendentes(); break;
    case 'csv-pendentes': gerarCSV(vendas.filter((v) => !v.exportado), `vendas-pendentes-${hojeISO()}.csv`); break;
    case 'csv-todas': gerarCSV(vendas, `vendas-todas-${hojeISO()}.csv`); break;
    case 'marcar-exportadas': {
      const n = vendas.filter((v) => !v.exportado).length;
      if (!n) { toast('Nada pendente.'); break; }
      if (confirm(`Marcar ${n} venda(s) como já exportadas? Use isso depois de colar o CSV na planilha.`)) {
        vendas.forEach((v) => { v.exportado = true; }); salvarVendas(); render();
      }
      break;
    }
    case 'salvar-cfg':
      cfg.url = $('#cfg-url').value.trim(); cfg.token = $('#cfg-token').value.trim(); salvarCfg(); toast('Configuração salva'); break;
    case 'testar':
      cfg.url = $('#cfg-url').value.trim(); cfg.token = $('#cfg-token').value.trim(); salvarCfg();
      chamarScript({ acao: 'ping' }).then((j) => toast('Conectado à planilha "' + j.planilha + '" ✔'))
        .catch((err) => toast(msgErro(err), true));
      break;
    case 'abrir-url':
      cfg.url = $('#cfg-url').value.trim(); salvarCfg();
      if (cfg.url) window.open(cfg.url, '_blank'); else toast('Cole a URL primeiro.', true);
      break;
    case 'copiar-script':
      navigator.clipboard.writeText($('#script-code').value).then(() => toast('Código copiado')).catch(() => {
        $('#script-code').select(); toast('Selecione e copie manualmente.');
      });
      break;
    case 'backup':
      baixarArquivo(`pdv-backup-${hojeISO()}.json`, JSON.stringify({ versao: 1, produtos, vendas, cfg }, null, 1), 'application/json');
      break;
    case 'restaurar': $('#file-restore').click(); break;
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('tile')) { e.preventDefault(); addAoCarrinho(e.target.dataset.id, 1); }
});

$('#file-restore').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.produtos) || !Array.isArray(d.vendas)) throw new Error('arquivo inválido');
    if (!confirm(`Restaurar backup com ${d.produtos.length} produtos e ${d.vendas.length} vendas? Isso substitui os dados atuais.`)) return;
    produtos = d.produtos; vendas = d.vendas; cfg = { ...cfg, ...(d.cfg || {}) };
    salvarProdutos(); salvarVendas(); salvarCfg(); render();
    toast('Backup restaurado');
  } catch (err) { toast('Não consegui ler o backup: ' + err.message, true); }
});

$('#busca').addEventListener('input', renderGrid);
$('#filtro-data').addEventListener('change', (e) => { filtroData = e.target.value; renderVendas(); });

/* ================= Início ================= */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render();
$('#cartbar').hidden = false;
if (!cfg.local) setTimeout(abrirLocal, 300);
