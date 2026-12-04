'use strict';

const VERSAO = 4;

/* ================= Atualização e erros ================= */
async function forcarAtualizacao() {
  try {
    if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
  } catch { /* segue para o recarregamento mesmo assim */ }
  location.replace(location.pathname + '?atualizar=' + Date.now());
}
let recarregando = false;
function avisoFatal(msg) {
  if (recarregando || document.getElementById('aviso-fatal')) return;
  const d = document.createElement('div');
  d.id = 'aviso-fatal';
  d.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:99;background:#c0392b;color:#fff;padding:12px 14px;border-radius:12px;font:15px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)';
  d.innerHTML = 'O app encontrou um problema e pode não funcionar direito.<br><small style="opacity:.85">' +
    String(msg).replace(/[<>&]/g, '') + '</small><br><button style="margin-top:8px;padding:10px 14px;border:0;border-radius:10px;font-weight:700">Atualizar app</button>';
  d.querySelector('button').onclick = forcarAtualizacao;
  document.body.appendChild(d);
}
window.addEventListener('error', (e) => {
  if (e.filename && !e.filename.startsWith(location.origin)) return; // erro de extensão/outro site
  avisoFatal(e.message || 'erro desconhecido');
});

// Se a página (HTML) for de outra versão, recarrega uma vez buscando tudo de novo.
(function checarVersao() {
  const faltando = ['btn-sync', 'desc-valor', 'grid-combos', 'tab-planilha', 'sobre'].filter((id) => !document.getElementById(id));
  if (!faltando.length) {
    sessionStorage.removeItem('pdv.recarregou');
    if (location.search.includes('atualizar=')) history.replaceState(null, '', location.pathname);
    return;
  }
  if (!sessionStorage.getItem('pdv.recarregou')) {
    sessionStorage.setItem('pdv.recarregou', '1');
    recarregando = true;
    forcarAtualizacao();
  } else {
    avisoFatal('Arquivos de versões diferentes. Conecte à internet e toque em Atualizar app.');
  }
  throw new Error('versão misturada: faltando ' + faltando.join(', '));
})();

/* ================= Dados iniciais (da planilha "Base de produtos") ================= */
const PRODUTOS_INICIAIS = [
  ['Imã', 0.47], ['Quadrito', 0.57], ['Porta Chaves', 2.65], ['Marca Páginas Magnético', 0.39],
  ['Botton', 0.94], ['Estojo Fabricado', 0], ['Estojo Comprado', 4.08], ['Ecobag Fabricada', 0],
  ['Ecobag Comprada', 7.54], ['Caneca', 8.47], ['Isqueiro', 1.20], ['Cinzeiro', 3.99],
  ['Kit de Adesivos', 0.35], ['Chaveiro redondo', 1.48], ['Chaveiro quadrado', 0.98],
  ['Porta Polaroid', 0], ['Pagitô', 0], ['Cachepô', 0.68],
];
const PAGAMENTOS = ['Pix', 'Dinheiro', 'Crédito', 'Débito'];
const STATUS_ENC = ['Pendente', 'Em produção', 'Pronta', 'Entregue', 'Cancelada'];
const STATUS_FECHADOS = ['Entregue', 'Cancelada'];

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
  produtos = PRODUTOS_INICIAIS.map(([nome, custo], i) => ({ id: uid() + i, nome, preco: 0, preco2: 0, custo, ativo: true, atualizado: 1, _sujo: true }));
}
// migração da versão 1: produtos sem data de atualização
produtos.forEach((p) => {
  if (p.atualizado === undefined) { p.atualizado = p.preco > 0 ? Date.now() : 1; p._sujo = true; }
  if (p.preco2 === undefined) p.preco2 = 0;
});
let combos = store.get('combos', []);
let encomendas = store.get('encomendas', []);
let vendas = store.get('vendas', []);
let cfg = store.get('cfg', { local: '', cidade: '', url: '', token: '', pagamento: 'Pix' });
let carrinho = store.get('carrinho', []);
if (carrinho.some((l) => !l.tipo)) carrinho = []; // formato antigo
let encVinculada = store.get('encVinculada', null); // encomenda sendo finalizada como venda
let syncEstado = store.get('syncEstado', { ultima: 0, erro: '', aCadastrar: 0 });

const salvar = {
  produtos: () => store.set('produtos', produtos),
  combos: () => store.set('combos', combos),
  encomendas: () => store.set('encomendas', encomendas),
  vendas: () => store.set('vendas', vendas),
  cfg: () => store.set('cfg', cfg),
  carrinho: () => { store.set('carrinho', carrinho); store.set('encVinculada', encVinculada); },
  sync: () => store.set('syncEstado', syncEstado),
};
salvar.produtos();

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
const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const vivos = (lista) => lista.filter((x) => !x.excluido);
const prodPorNome = (nome) => vivos(produtos).find((p) => p.nome.toLowerCase() === String(nome).toLowerCase());
function marcar(rec) { rec.atualizado = Date.now(); rec._sujo = true; agendarSync(); }

/* Distribui um total em centavos proporcionalmente aos pesos (maior resto). */
function ratear(totalCents, pesos) {
  let soma = pesos.reduce((s, p) => s + Math.max(p, 0), 0);
  const w = soma > 0 ? pesos.map((p) => Math.max(p, 0)) : pesos.map(() => 1);
  soma = soma > 0 ? soma : w.length;
  const brutos = w.map((p) => (totalCents * p) / soma);
  const out = brutos.map(Math.floor);
  let resto = totalCents - out.reduce((s, v) => s + v, 0);
  const ordem = brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; resto > 0 && k < ordem.length; k++, resto--) out[ordem[k][1]]++;
  return out;
}

/* Valor de uma linha do carrinho, já com o preço a partir da 2ª unidade. */
function valorLinha(l) {
  if (l.tipo === 'p' && l.preco2 > 0 && l.qtd > 1) return cent(l.preco + (l.qtd - 1) * l.preco2);
  return cent(l.qtd * l.preco);
}
const brutoCarrinho = () => cent(carrinho.reduce((s, l) => s + valorLinha(l), 0));
let descTipo = 'R$';
function descontoCarrinho(bruto) {
  const v = parseValor($('#desc-valor').value);
  if (!v) return 0;
  return descTipo === '%' ? cent(Math.min(bruto, (bruto * Math.min(v, 100)) / 100)) : Math.min(v, bruto);
}

/* Transforma o carrinho em linhas por produto (combos abertos, desconto rateado). */
function gerarItens(linhasCarrinho, desconto) {
  const rows = [];
  for (const l of linhasCarrinho) {
    const totalC = Math.round(valorLinha(l) * 100);
    if (l.tipo === 'c') {
      const comps = l.itens.map((i) => ({ nome: i.nome, qtd: i.qtd * l.qtd, peso: (prodPorNome(i.nome)?.preco || 0) * i.qtd }));
      ratear(totalC, comps.map((c) => c.peso)).forEach((c, k) => rows.push({ nome: comps[k].nome, qtd: comps[k].qtd, cents: c, origem: 'Combo ' + l.nome }));
    } else {
      rows.push({ nome: l.nome, qtd: l.qtd, cents: totalC, origem: l.preco2 > 0 && l.qtd > 1 ? 'preço 2ª un.' : '' });
    }
  }
  const dC = Math.round(desconto * 100);
  if (dC > 0) ratear(dC, rows.map((r) => r.cents)).forEach((d, k) => { rows[k].cents -= d; });
  return rows.map((r) => ({ nome: r.nome, qtd: r.qtd, total: r.cents / 100, preco: Math.round((r.cents / 100 / r.qtd) * 1e6) / 1e6, origem: r.origem }));
}
const itemTotal = (i) => (i.total !== undefined ? i.total : cent(i.qtd * i.preco));
const totalVenda = (v) => (v.total !== undefined ? v.total : cent(v.itens.reduce((s, i) => s + itemTotal(i), 0)));

let toastTimer;
function toast(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('erro', erro);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), erro ? Math.max(4500, msg.length * 60) : 2400);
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
  if (abaAtual === 'vender') { renderGrid(); renderCartbar(); }
  if (abaAtual === 'vendas') renderVendas();
  if (abaAtual === 'encomendas') renderEncomendas();
  if (abaAtual === 'produtos') renderProdutos();
  if (abaAtual === 'combos') renderCombos();
  if (abaAtual === 'planilha') renderPlanilha();
}

const temSujos = () => [produtos, combos, encomendas].some((l) => l.some((x) => x._sujo));
function renderTopo() {
  const txt = cfg.local ? cfg.local + (cfg.cidade ? ' · ' + cfg.cidade : '') : 'Definir feira';
  $('#local-label').textContent = '📍 ' + txt;
  $('#btn-local').classList.toggle('vazio', !cfg.local);

  const pend = vendas.filter((v) => !v.exportado).length;
  const b = $('#badge-pend');
  b.hidden = pend === 0; b.textContent = pend;
  const abertas = vivos(encomendas).filter((e) => !STATUS_FECHADOS.includes(e.status)).length;
  const be = $('#badge-enc');
  be.hidden = abertas === 0; be.textContent = abertas;
  be.style.background = 'var(--accent)';

  const s = $('#btn-sync');
  s.classList.toggle('girando', sincronizando);
  s.classList.toggle('erro', !!syncEstado.erro && !sincronizando);
  s.classList.toggle('pend', !syncEstado.erro && !sincronizando && (pend > 0 || temSujos()));
}

function qtdNoCarrinho(tipo, ref) {
  return carrinho.filter((l) => l.tipo === tipo && l.ref === ref).reduce((s, l) => s + l.qtd, 0);
}

function renderGrid() {
  const termo = $('#busca').value.trim().toLowerCase();
  const ok = (n) => !termo || n.toLowerCase().includes(termo);

  const av = $('#aviso-encomenda');
  const enc = encVinculada && encomendas.find((e) => e.id === encVinculada);
  av.hidden = !enc;
  if (enc) av.innerHTML = `<span>Finalizando encomenda de <b>${esc(enc.cliente)}</b></span><button class="btn small ghost" data-action="desvincular-enc">Cancelar</button>`;

  const cs = vivos(combos).filter((c) => c.ativo && ok(c.nome));
  $('#grid-combos').innerHTML = cs.map((c) => {
    const q = qtdNoCarrinho('c', c.id);
    return `<div class="tile combo${q ? ' in-cart' : ''}" data-action="add-combo" data-id="${c.id}" role="button" tabindex="0">
      <div><div class="tipo">Combo</div><div class="nome">${esc(c.nome)}</div>
      <div class="comp">${c.itens.map((i) => `${i.qtd}× ${esc(i.nome)}`).join(', ')}</div></div>
      <div class="preco">${brl(c.preco)}</div>
      ${q ? `<span class="qtd">${q}</span><button class="menos" data-action="sub-combo" data-id="${c.id}" aria-label="Tirar um">−</button>` : ''}
    </div>`;
  }).join('');

  const lista = vivos(produtos).filter((p) => p.ativo && ok(p.nome));
  if (!lista.length && !cs.length) {
    $('#grid').innerHTML = `<div class="vazio-msg">${termo ? 'Nada encontrado.' : 'Nenhum produto ativo. Cadastre na aba Produtos.'}</div>`;
    return;
  }
  $('#grid').innerHTML = lista.map((p) => {
    const q = qtdNoCarrinho('p', p.id);
    return `<div class="tile${q ? ' in-cart' : ''}" data-action="add" data-id="${p.id}" role="button" tabindex="0">
      <div class="nome">${esc(p.nome)}</div>
      <div>
        ${p.preco > 0 ? `<div class="preco">${brl(p.preco)}</div>` : `<div class="preco sem">sem preço</div>`}
        ${p.preco2 > 0 ? `<div class="preco2">2ª+ ${brl(p.preco2)}</div>` : ''}
      </div>
      ${q ? `<span class="qtd">${q}</span><button class="menos" data-action="sub" data-id="${p.id}" aria-label="Tirar um">−</button>` : ''}
    </div>`;
  }).join('');
}

function renderCartbar() {
  const itens = carrinho.reduce((s, i) => s + i.qtd, 0);
  $('#cart-total').textContent = brl(brutoCarrinho());
  $('#cart-qtd').textContent = itens ? `${itens} ${itens === 1 ? 'item' : 'itens'}` : 'Carrinho vazio';
  $('#btn-checkout').disabled = !itens;
}

/* ----- Vendas ----- */
let filtroData = hojeISO();
function renderVendas() {
  $('#filtro-data').value = filtroData || '';
  $('#btn-todos').classList.toggle('primary', !filtroData);
  const lista = vendas.filter((v) => !filtroData || v.data === filtroData).sort((a, b) => b.ts.localeCompare(a.ts));

  if (!lista.length) {
    $('#resumo').innerHTML = '';
    $('#lista-vendas').innerHTML = `<div class="vazio-msg">Nenhuma venda ${filtroData ? 'neste dia' : 'registrada'}.</div>`;
    return;
  }
  let total = 0, itens = 0, custo = 0, descontos = 0;
  const porPag = {}, porProd = {};
  for (const v of lista) {
    const t = totalVenda(v);
    total += t; descontos += v.desconto || 0;
    porPag[v.pagamento || '—'] = (porPag[v.pagamento || '—'] || 0) + t;
    for (const i of v.itens) {
      itens += i.qtd;
      custo += i.qtd * (prodPorNome(i.nome)?.custo || 0);
      const pp = porProd[i.nome] || (porProd[i.nome] = { qtd: 0, valor: 0 });
      pp.qtd += i.qtd; pp.valor += itemTotal(i);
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
        ${descontos ? `<tr><td class="hint">Descontos dados</td><td class="num hint">${brl(descontos)}</td></tr>` : ''}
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
    const linhas = v.linhas || v.itens.map((i) => ({ txt: `${i.qtd}× ${i.nome}`, valor: itemTotal(i) }));
    return `<div class="card venda">
      <div class="venda-head">
        <b>${brl(totalVenda(v))}</b>
        <span class="tag ${v.exportado ? 'ok' : 'pend'}">${v.exportado ? 'exportada' : 'pendente'}</span>
      </div>
      <div class="meta">${filtroData ? '' : dataBR(v.data) + ' '}${hora} · ${esc(v.pagamento || '')} · ${esc(v.local)}${v.cidade ? ' / ' + esc(v.cidade) : ''}</div>
      <ul>${linhas.map((l) => `<li>${esc(l.txt)} — ${brl(l.valor)}</li>`).join('')}</ul>
      ${v.desconto ? `<div class="meta">Desconto: ${brl(v.desconto)}</div>` : ''}
      ${v.obs ? `<div class="meta">Obs: ${esc(v.obs)}</div>` : ''}
      <div class="row gap" style="justify-content:flex-end">
        <button class="btn small danger" data-action="excluir-venda" data-id="${v.id}">Excluir</button>
      </div>
    </div>`;
  }).join('');
}

/* ----- Encomendas ----- */
let filtroEnc = 'abertas';
function renderEncomendas() {
  document.querySelectorAll('#filtro-enc button').forEach((b) => b.classList.toggle('on', b.dataset.f === filtroEnc));
  const hoje = hojeISO();
  const lista = vivos(encomendas)
    .filter((e) => filtroEnc === 'todas' || !STATUS_FECHADOS.includes(e.status))
    .sort((a, b) => (a.entrega || '9999').localeCompare(b.entrega || '9999') || a.criada - b.criada);
  if (!lista.length) {
    $('#lista-encomendas').innerHTML = `<div class="vazio-msg">Nenhuma encomenda ${filtroEnc === 'abertas' ? 'em aberto' : ''}.</div>`;
    return;
  }
  const corStatus = { Pendente: 'pend', 'Em produção': 'info', Pronta: 'ok', Entregue: 'ok', Cancelada: 'danger' };
  $('#lista-encomendas').innerHTML = lista.map((e) => {
    const atrasada = e.entrega && e.entrega < hoje && !STATUS_FECHADOS.includes(e.status);
    const falta = cent((e.total || 0) - (e.sinal || 0));
    return `<div class="card venda enc${atrasada ? ' atrasada' : ''}">
      <div class="enc-head">
        <div><b>${esc(e.cliente)}</b><div class="meta">${e.entrega ? 'Entrega ' + dataBR(e.entrega) : 'Sem data'}${atrasada ? ' · <span style="color:var(--danger)">atrasada</span>' : ''}${e.contato ? ' · ' + esc(e.contato) : ''}</div></div>
        <span class="tag ${corStatus[e.status] || 'pend'}">${esc(e.status)}</span>
      </div>
      <ul>${e.itens.map((i) => `<li>${i.qtd}× ${esc(i.nome)}${i.preco ? ' — ' + brl(i.preco) : ''}</li>`).join('')}</ul>
      <div class="meta">Total ${brl(e.total)} · Sinal ${brl(e.sinal)} · <b>Falta ${brl(falta)}</b></div>
      ${e.obs ? `<div class="meta">Obs: ${esc(e.obs)}</div>` : ''}
      ${e.vendaId ? '<div class="meta">✔ Venda registrada</div>' : ''}
      <div class="enc-acoes">
        <select class="input" data-status="${e.id}" aria-label="Status">${STATUS_ENC.map((s) => `<option${s === e.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
        ${e.contato ? `<button class="btn small ghost" data-action="whats" data-id="${e.id}">WhatsApp</button>` : ''}
        ${!e.vendaId && e.status !== 'Cancelada' ? `<button class="btn small" data-action="enc-venda" data-id="${e.id}">Registrar venda</button>` : ''}
        <button class="btn small ghost" data-action="editar-encomenda" data-id="${e.id}">Editar</button>
      </div>
    </div>`;
  }).join('');
}

/* ----- Produtos ----- */
function renderProdutos() {
  const lista = vivos(produtos);
  if (!lista.length) { $('#lista-produtos').innerHTML = '<div class="vazio-msg">Nenhum produto cadastrado.</div>'; return; }
  $('#lista-produtos').innerHTML = lista.map((p) => `
    <div class="card prod-row${p.ativo ? '' : ' inativo'}" data-action="editar-produto" data-id="${p.id}">
      <div>
        <div><b>${esc(p.nome)}</b> ${p.naBase === false ? '<span class="tag warn">fora da planilha</span>' : ''}</div>
        <div class="sub">custo ${brl(p.custo)}${p.preco > 0 ? ' · margem ' + brl(p.preco - (p.custo || 0)) : ''}${p.preco2 > 0 ? ' · 2ª+ ' + brl(p.preco2) : ''}${p.ativo ? '' : ' · oculto'}</div>
      </div>
      <div class="num">${p.preco > 0 ? `<b>${brl(p.preco)}</b>` : '<span class="tag pend">sem preço</span>'}</div>
    </div>`).join('');
}

/* ----- Combos ----- */
function precoSeparado(itens) { return cent(itens.reduce((s, i) => s + (prodPorNome(i.nome)?.preco || 0) * i.qtd, 0)); }
function renderCombos() {
  const lista = vivos(combos);
  if (!lista.length) { $('#lista-combos').innerHTML = '<div class="vazio-msg">Nenhum combo ainda.</div>'; return; }
  $('#lista-combos').innerHTML = lista.map((c) => {
    const sep = precoSeparado(c.itens);
    return `<div class="card prod-row${c.ativo ? '' : ' inativo'}" data-action="editar-combo" data-id="${c.id}">
      <div>
        <div><b>${esc(c.nome)}</b></div>
        <div class="sub">${c.itens.map((i) => `${i.qtd}× ${esc(i.nome)}`).join(', ')}</div>
        ${sep > c.preco ? `<div class="sub" style="color:var(--ok)">economia de ${brl(sep - c.preco)}</div>` : ''}
      </div>
      <div class="num"><b>${brl(c.preco)}</b></div>
    </div>`;
  }).join('');
}

/* ----- Planilha ----- */
let scriptCarregado = false;
function renderPlanilha() {
  const pend = vendas.filter((v) => !v.exportado);
  $('#sync-info').textContent = !cfg.url ? 'Planilha não conectada'
    : pend.length ? `${pend.length} ${pend.length === 1 ? 'venda pendente' : 'vendas pendentes'}`
    : temSujos() ? 'Alterações a sincronizar' : 'Tudo sincronizado ✔';
  const partes = [];
  if (syncEstado.ultima) partes.push('Última sincronização: ' + new Date(syncEstado.ultima).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }));
  if (syncEstado.aCadastrar) partes.push(`⚠ ${syncEstado.aCadastrar} linha(s) na aba "Vendas a cadastrar" esperando o produto ser incluído na Base de produtos`);
  if (syncEstado.erro) partes.push('Último erro: ' + syncEstado.erro);
  $('#sync-sub').innerHTML = partes.map(esc).join('<br>');
  if (document.activeElement !== $('#cfg-url')) $('#cfg-url').value = cfg.url || '';
  if (document.activeElement !== $('#cfg-token')) $('#cfg-token').value = cfg.token || '';
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#sobre').innerHTML = `Versão do app: <b>${VERSAO}</b> · ${instalado ? 'aberto como app instalado' : 'aberto pelo navegador'}<br><span id="persist-info"></span>`;
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then((p) => {
      const el = $('#persist-info');
      if (el) el.textContent = p ? 'Dados protegidos contra limpeza automática ✔' : 'Dados guardados no celular (sem proteção extra do navegador)';
    }).catch(() => {});
  }
  if (!scriptCarregado) {
    scriptCarregado = true;
    fetch('apps-script.gs').then((r) => r.text()).then((t) => { $('#script-code').value = t; }).catch(() => {});
  }
}

/* ================= Carrinho ================= */
function addAoCarrinho(tipo, ref, delta) {
  const fonte = tipo === 'c' ? combos.find((x) => x.id === ref) : produtos.find((x) => x.id === ref);
  if (!fonte) return;
  let l = carrinho.find((i) => i.tipo === tipo && i.ref === ref);
  if (!l && delta > 0) {
    l = { tipo, ref, nome: fonte.nome, qtd: 0, preco: fonte.preco, preco2: tipo === 'p' ? fonte.preco2 || 0 : 0 };
    if (tipo === 'c') l.itens = fonte.itens.map((i) => ({ ...i }));
    carrinho.push(l);
  }
  if (!l) return;
  l.qtd += delta;
  if (l.qtd <= 0) carrinho = carrinho.filter((i) => i !== l);
  salvar.carrinho();
  if (delta > 0 && navigator.vibrate) navigator.vibrate(15);
  renderGrid(); renderCartbar();
}

let pagamentoSel = cfg.pagamento || 'Pix';
function renderCheckout() {
  if (!carrinho.length) { $('#dlg-checkout').close(); render(); return; }
  $('#cart-itens').innerHTML = carrinho.map((l, idx) => `
    <div class="item">
      <div>
        <div class="nome">${l.tipo === 'c' ? 'Combo: ' : ''}${esc(l.nome)}</div>
        ${l.tipo === 'c' ? `<div class="sub">${l.itens.map((i) => `${i.qtd}× ${esc(i.nome)}`).join(', ')}</div>` : ''}
        <label class="preco-in">R$ <input type="text" inputmode="decimal" data-preco="${idx}" value="${l.preco ? num2(l.preco) : ''}" placeholder="preço" class="${l.preco ? '' : 'sem'}"> ${l.tipo === 'c' ? 'o combo' : 'cada'}</label>
        ${l.tipo === 'p' && l.preco2 > 0 ? `<div class="preco2-info">a partir da 2ª: ${brl(l.preco2)}</div>` : ''}
      </div>
      <div class="stepper">
        <button type="button" data-action="ck-menos" data-idx="${idx}" aria-label="Menos">−</button>
        <span>${l.qtd}</span>
        <button type="button" data-action="ck-mais" data-idx="${idx}" aria-label="Mais">+</button>
      </div>
      <div></div>
      <div class="subtotal" data-subtotal="${idx}">${brl(valorLinha(l))}</div>
    </div>`).join('');
  $('#pagamentos').innerHTML = PAGAMENTOS.map((p) => `<button type="button" data-action="pag" data-pag="${p}" class="${p === pagamentoSel ? 'on' : ''}">${p}</button>`).join('');
  document.querySelectorAll('#desc-tipo button').forEach((b) => b.classList.toggle('on', b.dataset.t === descTipo));
  $('#desc-valor').placeholder = descTipo === '%' ? '0 %' : '0,00';
  $('#troco-box').hidden = pagamentoSel !== 'Dinheiro';
  atualizarTotais();
}
function atualizarTotais() {
  const bruto = brutoCarrinho();
  const desc = descontoCarrinho(bruto);
  const total = cent(bruto - desc);
  carrinho.forEach((l, idx) => {
    const el = document.querySelector(`[data-subtotal="${idx}"]`);
    if (el) el.textContent = brl(valorLinha(l));
  });
  $('#linha-bruto').hidden = !desc;
  $('#linha-desc').hidden = !desc;
  $('#ck-bruto').textContent = brl(bruto);
  $('#ck-desc').textContent = '− ' + brl(desc);
  $('#ck-total').textContent = brl(total);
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
  salvar.carrinho();
  atualizarTotais();
});
$('#recebido').addEventListener('input', atualizarTotais);
$('#desc-valor').addEventListener('input', atualizarTotais);

function confirmarVenda() {
  if (!carrinho.length) return;
  if (!cfg.local) { toast('Defina a feira/local antes de vender.', true); abrirLocal(); return; }
  const semPreco = carrinho.find((i) => !(i.preco > 0));
  if (semPreco && !confirm(`"${semPreco.nome}" está sem preço (R$ 0,00). Registrar assim mesmo?`)) return;

  const bruto = brutoCarrinho();
  const desconto = descontoCarrinho(bruto);
  const agora = new Date();
  const enc = encVinculada && encomendas.find((e) => e.id === encVinculada);
  const obsDigitada = $('#obs').value.trim();
  const venda = {
    id: uid(),
    ts: agora.toISOString(),
    data: hojeISO(agora),
    local: cfg.local,
    cidade: cfg.cidade || '',
    pagamento: pagamentoSel,
    obs: [enc ? 'Encomenda de ' + enc.cliente : '', obsDigitada].filter(Boolean).join(' · '),
    bruto, desconto, total: cent(bruto - desconto),
    linhas: carrinho.map((l) => ({ txt: `${l.qtd}× ${l.tipo === 'c' ? 'Combo ' : ''}${l.nome}`, valor: valorLinha(l) })),
    itens: gerarItens(carrinho, desconto),
    exportado: false,
  };
  vendas.push(venda);
  salvar.vendas();

  // lembra o preço digitado para produtos que estavam sem preço
  for (const l of carrinho) {
    if (l.tipo !== 'p') continue;
    const p = produtos.find((x) => x.id === l.ref);
    if (p && !(p.preco > 0) && l.preco > 0) { p.preco = l.preco; marcar(p); }
  }
  salvar.produtos();
  if (enc) { enc.vendaId = venda.id; enc.status = 'Entregue'; marcar(enc); salvar.encomendas(); }

  cfg.pagamento = pagamentoSel; salvar.cfg();
  carrinho = []; encVinculada = null; salvar.carrinho();
  $('#obs').value = ''; $('#recebido').value = ''; $('#desc-valor').value = '';
  $('#dlg-checkout').close();
  toast(`Venda registrada: ${brl(venda.total)}`);
  render();
  agendarSync(1500);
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
  salvar.cfg();
  renderTopo();
});

/* ================= Produtos (edição) ================= */
let prodEditando = null;
function abrirProduto(id) {
  prodEditando = id ? produtos.find((p) => p.id === id) : null;
  $('#prod-titulo').textContent = prodEditando ? 'Editar produto' : 'Novo produto';
  $('#p-nome').value = prodEditando?.nome || '';
  $('#p-preco').value = prodEditando?.preco ? num2(prodEditando.preco) : '';
  $('#p-preco2').value = prodEditando?.preco2 ? num2(prodEditando.preco2) : '';
  $('#p-custo').value = prodEditando?.custo ? num2(prodEditando.custo) : '';
  $('#p-ativo').checked = prodEditando ? prodEditando.ativo : true;
  $('#btn-del-prod').hidden = !prodEditando;
  const av = $('#prod-aviso');
  av.hidden = !(!prodEditando || prodEditando.naBase === false);
  av.textContent = 'Produto que não estiver na aba "Base de produtos" com o mesmo nome tem as vendas guardadas na aba "Vendas a cadastrar" até ser incluído lá.';
  $('#dlg-produto').showModal();
}
$('#form-produto').addEventListener('submit', (e) => {
  const nome = $('#p-nome').value.trim();
  if (!nome) { e.preventDefault(); return; }
  const dup = vivos(produtos).find((p) => p.nome.toLowerCase() === nome.toLowerCase() && p !== prodEditando);
  if (dup) { e.preventDefault(); toast('Já existe um produto com esse nome.', true); return; }
  const dados = { nome, preco: parseValor($('#p-preco').value), preco2: parseValor($('#p-preco2').value), custo: parseValor($('#p-custo').value), ativo: $('#p-ativo').checked };
  if (prodEditando) {
    const antigo = prodEditando.nome;
    Object.assign(prodEditando, dados);
    marcar(prodEditando);
    if (antigo !== nome) renomearEmCombos(antigo, nome);
    carrinho.forEach((l) => { if (l.tipo === 'p' && l.ref === prodEditando.id) { l.nome = nome; l.preco2 = dados.preco2; } });
    salvar.carrinho();
  } else {
    const p = { id: uid(), ...dados, naBase: false };
    marcar(p);
    produtos.push(p);
  }
  salvar.produtos();
  render();
  toast('Produto salvo');
});
function renomearEmCombos(antigo, novo) {
  for (const c of combos) {
    let mudou = false;
    c.itens.forEach((i) => { if (i.nome === antigo) { i.nome = novo; mudou = true; } });
    if (mudou) marcar(c);
  }
  salvar.combos();
}

/* ================= Editor de itens (combos e encomendas) ================= */
let edItens = [];
function opcoesProdutos(sel) {
  sel.innerHTML = vivos(produtos).map((p) => `<option value="${esc(p.nome)}">${esc(p.nome)}${p.preco ? ' — ' + brl(p.preco) : ''}</option>`).join('');
}
function renderEdItens(box, comPreco) {
  if (!edItens.length) { box.innerHTML = '<div class="hint">Nenhum item ainda.</div>'; return; }
  box.innerHTML = edItens.map((i, k) => `<div class="ed-item">
    <span class="grow">${i.qtd}× ${esc(i.nome)}</span>
    ${comPreco ? `<input type="text" inputmode="decimal" data-ed-preco="${k}" value="${i.preco ? num2(i.preco) : ''}" placeholder="preço un.">` : ''}
    <button type="button" class="x" data-action="ed-remover" data-k="${k}" aria-label="Remover">×</button>
  </div>`).join('');
}
function addEdItem(selId, qtdId, comPreco) {
  const nome = $(selId).value;
  const qtd = Math.max(1, parseInt($(qtdId).value, 10) || 1);
  if (!nome) return;
  const ex = edItens.find((i) => i.nome === nome);
  if (ex) ex.qtd += qtd;
  else edItens.push({ nome, qtd, preco: comPreco ? prodPorNome(nome)?.preco || 0 : undefined });
  $(qtdId).value = 1;
}

/* ----- Combo ----- */
let comboEditando = null;
function abrirCombo(id) {
  comboEditando = id ? combos.find((c) => c.id === id) : null;
  edItens = comboEditando ? comboEditando.itens.map((i) => ({ ...i })) : [];
  $('#combo-titulo').textContent = comboEditando ? 'Editar combo' : 'Novo combo';
  $('#c-nome').value = comboEditando?.nome || '';
  $('#c-preco').value = comboEditando?.preco ? num2(comboEditando.preco) : '';
  $('#c-ativo').checked = comboEditando ? comboEditando.ativo : true;
  $('#btn-del-combo').hidden = !comboEditando;
  opcoesProdutos($('#c-add-prod'));
  atualizarComboInfo();
  $('#dlg-combo').showModal();
}
function atualizarComboInfo() {
  renderEdItens($('#c-itens'), false);
  const sep = precoSeparado(edItens), preco = parseValor($('#c-preco').value);
  $('#c-info').textContent = edItens.length ? `Separado sairia ${brl(sep)}${preco && sep > preco ? ` · economia de ${brl(sep - preco)}` : ''}` : '';
}
$('#c-preco').addEventListener('input', atualizarComboInfo);
$('#form-combo').addEventListener('submit', (e) => {
  const nome = $('#c-nome').value.trim();
  if (!nome || !edItens.length) { e.preventDefault(); toast('Dê um nome e adicione produtos ao combo.', true); return; }
  const dup = vivos(combos).find((c) => c.nome.toLowerCase() === nome.toLowerCase() && c !== comboEditando);
  if (dup) { e.preventDefault(); toast('Já existe um combo com esse nome.', true); return; }
  const dados = { nome, preco: parseValor($('#c-preco').value), itens: edItens.map((i) => ({ nome: i.nome, qtd: i.qtd })), ativo: $('#c-ativo').checked };
  if (comboEditando) Object.assign(comboEditando, dados);
  else { comboEditando = { id: uid(), ...dados }; combos.push(comboEditando); }
  marcar(comboEditando);
  salvar.combos(); render(); toast('Combo salvo');
});

/* ----- Encomenda ----- */
let encEditando = null;
function abrirEncomenda(id) {
  encEditando = id ? encomendas.find((x) => x.id === id) : null;
  edItens = encEditando ? encEditando.itens.map((i) => ({ ...i })) : [];
  $('#enc-titulo').textContent = encEditando ? 'Editar encomenda' : 'Nova encomenda';
  $('#e-cliente').value = encEditando?.cliente || '';
  $('#e-contato').value = encEditando?.contato || '';
  $('#e-entrega').value = encEditando?.entrega || '';
  $('#e-total').value = encEditando?.total ? num2(encEditando.total) : '';
  $('#e-sinal').value = encEditando?.sinal ? num2(encEditando.sinal) : '';
  $('#e-status').innerHTML = STATUS_ENC.map((s) => `<option${s === (encEditando?.status || 'Pendente') ? ' selected' : ''}>${s}</option>`).join('');
  $('#e-obs').value = encEditando?.obs || '';
  $('#btn-del-enc').hidden = !encEditando;
  opcoesProdutos($('#e-add-prod'));
  renderEdItens($('#e-itens'), true);
  $('#dlg-encomenda').showModal();
}
const somaEdItens = () => cent(edItens.reduce((s, i) => s + i.qtd * (i.preco || 0), 0));
function atualizarTotalEnc() { $('#e-total').value = edItens.length ? num2(somaEdItens()) : ''; }
$('#e-itens').addEventListener('input', (e) => {
  const k = e.target.dataset.edPreco;
  if (k === undefined) return;
  edItens[k].preco = parseValor(e.target.value);
  atualizarTotalEnc();
});
$('#form-encomenda').addEventListener('submit', (e) => {
  const cliente = $('#e-cliente').value.trim();
  if (!cliente) { e.preventDefault(); return; }
  const dados = {
    cliente, contato: $('#e-contato').value.trim(), entrega: $('#e-entrega').value,
    itens: edItens.map((i) => ({ nome: i.nome, qtd: i.qtd, preco: i.preco || 0 })),
    total: parseValor($('#e-total').value), sinal: parseValor($('#e-sinal').value),
    status: $('#e-status').value, obs: $('#e-obs').value.trim(),
  };
  if (encEditando) Object.assign(encEditando, dados);
  else { encEditando = { id: uid(), criada: Date.now(), vendaId: '', ...dados }; encomendas.push(encEditando); }
  marcar(encEditando);
  salvar.encomendas(); render(); toast('Encomenda salva');
});
document.addEventListener('change', (e) => {
  const id = e.target.dataset?.status;
  if (!id) return;
  const enc = encomendas.find((x) => x.id === id);
  if (!enc) return;
  enc.status = e.target.value; marcar(enc); salvar.encomendas(); render();
  if (enc.status === 'Entregue' && !enc.vendaId && confirm('Encomenda entregue. Registrar a venda agora?')) encomendaParaVenda(enc);
});

function encomendaParaVenda(enc) {
  if (carrinho.length && !confirm('O carrinho atual será substituído pelos itens da encomenda. Continuar?')) return;
  carrinho = enc.itens.map((i) => {
    const p = prodPorNome(i.nome);
    return { tipo: 'p', ref: p ? p.id : 'enc-' + i.nome, nome: p ? p.nome : i.nome, qtd: i.qtd, preco: i.preco || p?.preco || 0, preco2: 0 };
  });
  // se o total combinado for diferente da soma dos itens, a diferença entra como desconto
  const dif = cent(brutoCarrinho() - (enc.total || 0));
  $('#desc-valor').value = enc.total && dif > 0 ? num2(dif) : '';
  descTipo = 'R$';
  encVinculada = enc.id;
  salvar.carrinho();
  irPara('vender');
  renderCheckout();
  $('#dlg-checkout').showModal();
}

function abrirWhats(enc) {
  let tel = String(enc.contato).replace(/\D/g, '');
  if (tel.length <= 11) tel = '55' + tel;
  const msg = enc.status === 'Pronta'
    ? `Oi, ${enc.cliente}! Sua encomenda está pronta 💜`
    : `Oi, ${enc.cliente}! Sobre a sua encomenda:`;
  window.open(`https://wa.me/${tel}?text=${encodeURIComponent(msg)}`, '_blank');
}

/* ================= Exportação / sincronização ================= */
function obsLinha(v, i) {
  return [v.pagamento, i.origem, v.desconto ? 'desc. ' + brl(v.desconto) + ' na venda' : '', v.obs].filter(Boolean).join(' · ');
}
function linhasDe(lista) {
  const out = [];
  for (const v of lista.slice().sort((a, b) => a.ts.localeCompare(b.ts))) {
    for (const i of v.itens) {
      out.push({ venda: v.id, data: v.data, local: v.local, cidade: v.cidade, produto: i.nome, qtd: i.qtd, preco: i.preco, total: itemTotal(i), obs: obsLinha(v, i) });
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
  const q = (s) => { s = String(s ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const cab = ['Data', 'Feira / Local', 'Cidade', 'Produto', 'Quantidade', 'Preço unitário', 'Total', 'Observação'];
  const precoTxt = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  const linhas = linhasDe(lista).map((l) => [dataBR(l.data), l.local, l.cidade, l.produto, l.qtd, precoTxt(l.preco), num2(l.total), l.obs].map(q).join(';'));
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
  if (!cfg.url) throw new Error('Configure a URL do Apps Script primeiro (aba Planilha).');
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

const semPrivado = (r) => { const o = { ...r }; delete o._sujo; delete o.custo; delete o.naBase; return o; };

function aplicarServidor(j, enviados) {
  const custos = j.custos || {};
  const mesclar = (local, servidor, nome) => {
    const enviadoEm = Object.fromEntries((enviados[nome] || []).map((r) => [r.id, r.atualizado]));
    // registros alterados aqui DEPOIS do envio continuam valendo a versão local
    const aindaSujos = local.filter((r) => r._sujo && !(r.id in enviadoEm && enviadoEm[r.id] === r.atualizado));
    const out = servidor.filter((r) => !r.excluido).map((r) => ({ ...r, _sujo: false }));
    for (const s of aindaSujos) {
      const i = out.findIndex((r) => r.id === s.id || (nome !== 'encomendas' && r.nome && s.nome && r.nome.toLowerCase() === s.nome.toLowerCase()));
      if (i >= 0) out[i] = { ...s, id: out[i].id }; else out.push(s);
    }
    return out;
  };
  produtos = mesclar(produtos, j.produtos || [], 'produtos').map((p) => {
    const c = Object.keys(custos).find((k) => k.toLowerCase() === p.nome.toLowerCase());
    return { ...p, custo: c !== undefined ? custos[c] : (p.custo || 0), naBase: c !== undefined };
  });
  combos = mesclar(combos, j.combos || [], 'combos');
  encomendas = mesclar(encomendas, j.encomendas || [], 'encomendas');
  // o carrinho guarda o id; reaponta pelo nome caso o id tenha mudado (produto criado em outro celular)
  carrinho.forEach((l) => {
    const lista = l.tipo === 'c' ? combos : produtos;
    if (!lista.some((x) => x.id === l.ref)) {
      const x = lista.find((y) => y.nome.toLowerCase() === l.nome.toLowerCase());
      if (x) l.ref = x.id;
    }
  });
  salvar.produtos(); salvar.combos(); salvar.encomendas(); salvar.carrinho();
}

let sincronizando = false;
let syncTimer;
function agendarSync(ms = 4000) {
  clearTimeout(syncTimer);
  if (!cfg.url || !cfg.token) return;
  syncTimer = setTimeout(() => sincronizar(true), ms);
}
async function sincronizar(silencioso = false) {
  if (sincronizando) return;
  if (!cfg.url || !cfg.token) { if (!silencioso) { toast('Conecte a planilha na aba Planilha.', true); irPara('planilha'); } return; }
  if (!navigator.onLine) { if (!silencioso) toast('Sem internet agora. Tudo continua guardado no celular.', true); return; }
  sincronizando = true; renderTopo();
  const msgs = [];
  try {
    const pend = vendas.filter((v) => !v.exportado);
    if (pend.length) {
      const j = await chamarScript({ acao: 'vendas', linhas: linhasDe(pend) });
      const ok = new Set(j.vendas || pend.map((v) => v.id));
      vendas.forEach((v) => { if (ok.has(v.id)) v.exportado = true; });
      salvar.vendas();
      msgs.push(`${pend.length} venda(s) enviadas`);
      if (j.aCadastrar) msgs.push(`${j.aCadastrar} linha(s) foram para "Vendas a cadastrar"`);
    }
    const enviados = {
      produtos: produtos.filter((r) => r._sujo).map(semPrivado),
      combos: combos.filter((r) => r._sujo).map(semPrivado),
      encomendas: encomendas.filter((r) => r._sujo).map(semPrivado),
    };
    const j = await chamarScript({ acao: 'sync', mudancas: enviados });
    aplicarServidor(j, enviados);
    syncEstado = { ultima: Date.now(), erro: '', aCadastrar: j.aCadastrar || 0 };
    salvar.sync();
    if (!silencioso) toast(msgs.length ? msgs.join(' · ') : 'Sincronizado ✔');
    else if (msgs.length) toast(msgs.join(' · '));
  } catch (e) {
    syncEstado.erro = msgErro(e); salvar.sync();
    if (!silencioso) toast(syncEstado.erro, true);
  } finally {
    sincronizando = false;
    render();
  }
}
window.addEventListener('online', () => agendarSync(1000));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') agendarSync(1000); });

/* ================= Ações (delegação) ================= */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  switch (a) {
    case 'add': addAoCarrinho('p', id, 1); break;
    case 'sub': e.stopPropagation(); addAoCarrinho('p', id, -1); break;
    case 'add-combo': addAoCarrinho('c', id, 1); break;
    case 'sub-combo': e.stopPropagation(); addAoCarrinho('c', id, -1); break;
    case 'abrir-checkout': renderCheckout(); $('#dlg-checkout').showModal(); break;
    case 'ck-mais': case 'ck-menos': {
      const it = carrinho[el.dataset.idx];
      it.qtd += a === 'ck-mais' ? 1 : -1;
      if (it.qtd <= 0) carrinho.splice(el.dataset.idx, 1);
      salvar.carrinho(); renderCheckout(); break;
    }
    case 'pag': pagamentoSel = el.dataset.pag; renderCheckout(); break;
    case 'desc-tipo': descTipo = el.dataset.t; renderCheckout(); break;
    case 'limpar-carrinho':
      if (confirm('Esvaziar o carrinho?')) { carrinho = []; encVinculada = null; salvar.carrinho(); $('#desc-valor').value = ''; $('#dlg-checkout').close(); render(); }
      break;
    case 'desvincular-enc':
      encVinculada = null; carrinho = []; $('#desc-valor').value = ''; salvar.carrinho(); render(); break;
    case 'confirmar-venda': confirmarVenda(); break;
    case 'fechar-dialog': el.closest('dialog').close(); render(); break;
    case 'edit-local': abrirLocal(); break;
    case 'dia-todos': filtroData = filtroData ? '' : hojeISO(); renderVendas(); break;
    case 'excluir-venda': {
      const v = vendas.find((x) => x.id === id);
      if (!v) break;
      const aviso = v.exportado ? '\n\nAtenção: ela já foi enviada à planilha, apague lá também.' : '';
      if (confirm(`Excluir a venda de ${brl(totalVenda(v))}?${aviso}`)) {
        vendas = vendas.filter((x) => x.id !== id); salvar.vendas(); render(); toast('Venda excluída');
      }
      break;
    }
    case 'novo-produto': abrirProduto(null); break;
    case 'editar-produto': abrirProduto(id); break;
    case 'excluir-produto':
      if (prodEditando && confirm(`Excluir "${prodEditando.nome}"? As vendas antigas não são afetadas.`)) {
        prodEditando.excluido = true; marcar(prodEditando);
        carrinho = carrinho.filter((l) => !(l.tipo === 'p' && l.ref === prodEditando.id));
        salvar.produtos(); salvar.carrinho();
        $('#dlg-produto').close(); render();
      }
      break;
    case 'novo-combo': abrirCombo(null); break;
    case 'editar-combo': abrirCombo(id); break;
    case 'combo-add': addEdItem('#c-add-prod', '#c-add-qtd', false); atualizarComboInfo(); break;
    case 'excluir-combo':
      if (comboEditando && confirm(`Excluir o combo "${comboEditando.nome}"?`)) {
        comboEditando.excluido = true; marcar(comboEditando);
        carrinho = carrinho.filter((l) => !(l.tipo === 'c' && l.ref === comboEditando.id));
        salvar.combos(); salvar.carrinho();
        $('#dlg-combo').close(); render();
      }
      break;
    case 'ed-remover': {
      edItens.splice(Number(el.dataset.k), 1);
      if ($('#dlg-combo').open) atualizarComboInfo();
      else { renderEdItens($('#e-itens'), true); atualizarTotalEnc(); }
      break;
    }
    case 'nova-encomenda': abrirEncomenda(null); break;
    case 'editar-encomenda': abrirEncomenda(id); break;
    case 'enc-add': addEdItem('#e-add-prod', '#e-add-qtd', true); renderEdItens($('#e-itens'), true); atualizarTotalEnc(); break;
    case 'excluir-encomenda':
      if (encEditando && confirm(`Excluir a encomenda de ${encEditando.cliente}?`)) {
        encEditando.excluido = true; marcar(encEditando); salvar.encomendas();
        $('#dlg-encomenda').close(); render();
      }
      break;
    case 'filtro-enc': filtroEnc = el.dataset.f; renderEncomendas(); break;
    case 'whats': { const enc = encomendas.find((x) => x.id === id); if (enc) abrirWhats(enc); break; }
    case 'enc-venda': { const enc = encomendas.find((x) => x.id === id); if (enc) encomendaParaVenda(enc); break; }
    case 'sincronizar': sincronizar(false); break;
    case 'csv-pendentes': gerarCSV(vendas.filter((v) => !v.exportado), `vendas-pendentes-${hojeISO()}.csv`); break;
    case 'csv-todas': gerarCSV(vendas, `vendas-todas-${hojeISO()}.csv`); break;
    case 'marcar-exportadas': {
      const n = vendas.filter((v) => !v.exportado).length;
      if (!n) { toast('Nada pendente.'); break; }
      if (confirm(`Marcar ${n} venda(s) como já exportadas? Use isso depois de colar o CSV na planilha.`)) {
        vendas.forEach((v) => { v.exportado = true; }); salvar.vendas(); render();
      }
      break;
    }
    case 'salvar-cfg':
      cfg.url = $('#cfg-url').value.trim(); cfg.token = $('#cfg-token').value.trim(); salvar.cfg(); toast('Configuração salva'); agendarSync(500); break;
    case 'testar':
      cfg.url = $('#cfg-url').value.trim(); cfg.token = $('#cfg-token').value.trim(); salvar.cfg();
      chamarScript({ acao: 'ping' }).then((j) => {
        if (!j.versao || j.versao < 2) toast('Conectado, mas o script da planilha é antigo: cole o código novo e implante uma Nova versão.', true);
        else { toast('Conectado à planilha "' + j.planilha + '" ✔'); agendarSync(500); }
      }).catch((err) => toast(msgErro(err), true));
      break;
    case 'abrir-url':
      cfg.url = $('#cfg-url').value.trim(); salvar.cfg();
      if (cfg.url) window.open(cfg.url, '_blank'); else toast('Cole a URL primeiro.', true);
      break;
    case 'copiar-script':
      navigator.clipboard.writeText($('#script-code').value).then(() => toast('Código copiado')).catch(() => {
        $('#script-code').select(); toast('Selecione e copie manualmente.');
      });
      break;
    case 'backup':
      baixarArquivo(`pdv-backup-${hojeISO()}.json`, JSON.stringify({ versao: 2, produtos, combos, encomendas, vendas, cfg }, null, 1), 'application/json');
      break;
    case 'restaurar': $('#file-restore').click(); break;
    case 'atualizar-app':
      if (!navigator.onLine) { toast('Precisa de internet para atualizar.', true); break; }
      toast('Atualizando… seus dados continuam guardados.');
      setTimeout(forcarAtualizacao, 400);
      break;
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('tile')) {
    e.preventDefault();
    addAoCarrinho(e.target.classList.contains('combo') ? 'c' : 'p', e.target.dataset.id, 1);
  }
});

$('#file-restore').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.produtos) || !Array.isArray(d.vendas)) throw new Error('arquivo inválido');
    if (!confirm(`Restaurar backup com ${d.produtos.length} produtos e ${d.vendas.length} vendas? Isso substitui os dados atuais.`)) return;
    produtos = d.produtos; vendas = d.vendas; combos = d.combos || []; encomendas = d.encomendas || [];
    cfg = { ...cfg, ...(d.cfg || {}) };
    salvar.produtos(); salvar.vendas(); salvar.combos(); salvar.encomendas(); salvar.cfg(); render();
    toast('Backup restaurado');
  } catch (err) { toast('Não consegui ler o backup: ' + err.message, true); }
});

// a configuração é salva enquanto digita (não depende de apertar Salvar)
['#cfg-url', '#cfg-token'].forEach((sel) => $(sel).addEventListener('input', () => {
  cfg.url = $('#cfg-url').value.trim(); cfg.token = $('#cfg-token').value.trim(); salvar.cfg();
}));
$('#busca').addEventListener('input', renderGrid);
$('#filtro-data').addEventListener('change', (e) => { filtroData = e.target.value; renderVendas(); });

/* ================= Início ================= */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
render();
$('#cartbar').hidden = false;
if (!cfg.local) setTimeout(abrirLocal, 300);
agendarSync(1500);
