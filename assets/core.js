/* Núcleo compartilhado dos hubs (login, API, layout, tema e componentes).
 * Este arquivo é idêntico nos repositórios personal, dungeon-co, inteli e usp.
 * Nenhum dado pessoal fica aqui nem no navegador: tudo vem do servidor depois do login. */
(function () {
  'use strict';

  const CONFIG = {
    EXEC_URL: 'https://script.google.com/macros/s/AKfycbxx3n3OhSa_jC-3UkkU0P2tkfjbFSSrD7jxsh6VDhMBaTjTPBRY7WbQJMXNe4RXp79mUA/exec',
    CLIENT_ID: '876884915802-b49n80stnjui4htie3k4jpt44fjr6k6b.apps.googleusercontent.com'
  };

  const HUBS = [
    { key: 'personal', role: 'personal', name: 'Pessoal', base: '/personal/', links: [], pages: [
      ['Início', ''], ['Finanças', 'financas/'], ['Imóvel', 'imovel/'], ['Simulador Price', 'imovel/simulador-price/'], ['Saúde', 'saude/']] },
    { key: 'dungeon', role: 'dungeon', name: 'Dungeon Co.', base: '/dungeon-co/', links: [], pages: [
      ['Painel', ''], ['Caixa', 'caixa/'], ['Produção', 'producao/'], ['Orçamento & Estoque', 'orcamento/'], ['Fiscal', 'fiscal/', 'fiscal']] },
    { key: 'inteli', role: 'inteli', name: 'Inteli', base: '/inteli/', links: [], pages: [
      ['Início', ''], ['Aulas', 'aulas/'], ['EXEC', 'exec/']] },
    { key: 'usp', role: 'usp', name: 'USP', base: '/usp/', links: [], pages: [['Início', '']] }
  ];

  const TOKEN_KEY = 'dash.session';
  const THEME_KEY = 'dash.theme';
  let USER = null;

  /* ---------- utilidades ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v; // só usado com SVG fixo do próprio código
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const toNum = (v) => { if (typeof v === 'number') return v; const s = String(v ?? '').trim(); if (!s) return 0; return /,\d{1,2}$/.test(s) || /\.\d{3}(\D|$)/.test(s) ? num(s) : (isFinite(parseFloat(s)) ? parseFloat(s) : 0); };
  const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pct = (v, d = 0) => ((Number(v) || 0) * 100).toLocaleString('pt-BR', { maximumFractionDigits: d }) + '%';
  const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return d ? `${d}/${m}/${y}` : iso; };
  const ym = (iso) => String(iso || '').slice(0, 7);
  const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const monthLabel = (k) => { const [y, m] = k.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }); };
  const addMonths = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f ? f(x) : x) || 0), 0);
  const groupBy = (arr, f) => arr.reduce((m, x) => { const k = f(x); (m[k] = m[k] || []).push(x); return m; }, {});
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

  /* ---------- API ---------- */
  const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
  const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} };

  async function api(action, payload) {
    const body = JSON.stringify(Object.assign({ action, token: getToken() }, payload || {}));
    let res;
    try {
      const r = await fetch(CONFIG.EXEC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, redirect: 'follow' });
      res = await r.json();
    } catch (e) {
      throw new Error('Sem conexão com o servidor.');
    }
    if (!res.ok) {
      if (res.error === 'AUTH') { setToken(''); USER = null; showGate('Sua sessão expirou. Entre novamente.'); throw new Error('Sua sessão expirou. Entre novamente.'); }
      if (res.error === 'FORBIDDEN') throw new Error('Sem permissão para isso.');
      throw new Error(res.error || 'Erro.');
    }
    return res;
  }

  /** Coleção simples guardada no servidor. */
  function store(col) {
    return {
      col,
      list: async () => (await api('list', { col })).rows,
      save: async (row) => (await api('save', { col, row })).row,
      saveMany: async (rows) => (await api('saveMany', { col, rows })).rows,
      remove: async (id) => api('remove', { col, id })
    };
  }
  const settings = {
    get: async (scope) => (await api('getSettings', { scope })).settings || {},
    set: async (scope, patch) => (await api('setSettings', { scope, patch })).settings
  };

  /* ---------- tema ---------- */
  const ICON_SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const ICON_MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  function currentTheme() { try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch (e) { return 'dark'; } }
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
    const b = $('#themeBtn');
    if (b) { b.innerHTML = t === 'dark' ? ICON_SUN : ICON_MOON; b.title = t === 'dark' ? 'Modo claro' : 'Modo escuro'; }
    document.dispatchEvent(new CustomEvent('themechange'));
  }
  applyTheme(currentTheme());

  /* ---------- layout ---------- */
  function hubOf(key) { return HUBS.find((x) => x.key === key); }

  function renderHeader() {
    const hubKey = document.body.dataset.hub;
    const page = document.body.dataset.page || '';
    const hub = hubOf(hubKey);
    const roles = (USER && USER.roles) || [];
    const header = h('header', { class: 'topbar' },
      h('div', { class: 'topbar-row' },
        h('a', { class: 'brand', href: hub.base }, hub.name),
        h('nav', { class: 'hubs' }, HUBS.filter((x) => (x.key === hubKey || hub.links.includes(x.key)) && roles.includes(x.role)).length > 1
          ? HUBS.filter((x) => (x.key === hubKey || hub.links.includes(x.key)) && roles.includes(x.role)).map((x) =>
            h('a', { href: x.base, class: x.key === hubKey ? 'active' : '' }, x.name)) : []),
        h('div', { class: 'spacer' }),
        h('button', { id: 'themeBtn', class: 'icon-btn', type: 'button', onclick: () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark') }),
        USER ? h('button', { class: 'btn ghost sm', type: 'button', onclick: logout, title: USER.email }, 'Sair') : null),
      USER ? h('nav', { class: 'subnav' }, hub.pages.filter((p) => !p[2] || roles.includes(p[2])).map((p) =>
        h('a', { href: hub.base + p[1], class: p[1] === page ? 'active' : '' }, p[0]))) : null);
    const old = $('header.topbar');
    old ? old.replaceWith(header) : document.body.prepend(header);
    applyTheme(currentTheme());
  }

  function showGate(message) {
    $('#app') && ($('#app').hidden = true);
    let gate = $('#gate');
    if (!gate) {
      gate = h('section', { id: 'gate', class: 'gate' },
        h('div', { class: 'card gate-card' },
          h('h1', {}, 'Acesso restrito'),
          h('p', { class: 'muted' }, 'Entre com a conta Google autorizada.'),
          h('div', { id: 'gsiBtn' }),
          h('p', { id: 'gateMsg', class: 'muted small' })));
      document.body.appendChild(gate);
    }
    gate.hidden = false;
    $('#gateMsg').textContent = message || '';
    const init = () => {
      if (!window.google || !google.accounts || !google.accounts.id) return setTimeout(init, 200);
      google.accounts.id.initialize({ client_id: CONFIG.CLIENT_ID, callback: onCredential, auto_select: true, cancel_on_tap_outside: false });
      $('#gsiBtn').innerHTML = '';
      google.accounts.id.renderButton($('#gsiBtn'), { theme: currentTheme() === 'dark' ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'pt-BR' });
    };
    if (!$('script[data-gsi]')) {
      const s = h('script', { src: 'https://accounts.google.com/gsi/client', async: true, 'data-gsi': '1' });
      s.onerror = () => { $('#gateMsg').textContent = 'Não foi possível carregar o login do Google. Desative bloqueadores para este site.'; };
      document.head.appendChild(s);
    }
    init();
  }

  async function onCredential(resp) {
    $('#gateMsg').textContent = 'Verificando…';
    try {
      const r = await fetch(CONFIG.EXEC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'login', idToken: resp.credential }) });
      const res = await r.json();
      if (!res.ok) { $('#gateMsg').textContent = res.error === 'AUTH' ? 'Não foi possível validar o login.' : res.error; return; }
      setToken(res.token);
      USER = res.user;
      start();
    } catch (e) { $('#gateMsg').textContent = 'Sem conexão com o servidor.'; }
  }

  async function logout() {
    try { await api('logout'); } catch (e) {}
    setToken('');
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    location.reload();
  }

  let READY = null;
  async function start() {
    const hub = hubOf(document.body.dataset.hub);
    const needRole = document.body.dataset.role || hub.role;
    if (!USER) {
      if (!getToken()) { renderHeader(); return showGate(); }
      try { USER = (await api('whoami')).user; } catch (e) { renderHeader(); return showGate(e.message); }
      if (!USER) return;
    }
    renderHeader();
    const gate = $('#gate'); if (gate) gate.hidden = true;
    const app = $('#app');
    if (!USER.roles.includes(needRole)) {
      app.hidden = false;
      app.replaceChildren(h('div', { class: 'card empty' }, h('h2', {}, 'Sem acesso'), h('p', { class: 'muted' }, 'Esta área não está liberada para ' + USER.email + '.')));
      return;
    }
    app.hidden = false;
    if (READY) {
      try { await READY(USER); } catch (e) { toast(e.message, 'err'); }
    }
  }

  function boot(fn) {
    READY = fn;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }

  /* ---------- componentes ---------- */
  function toast(msg, kind) {
    let box = $('#toasts');
    if (!box) { box = h('div', { id: 'toasts' }); document.body.appendChild(box); }
    const t = h('div', { class: 'toast ' + (kind || '') }, msg);
    box.appendChild(t);
    setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3000);
  }

  async function busy(btn, fn) {
    const label = btn && btn.textContent;
    if (btn) { btn.disabled = true; btn.textContent = 'Aguarde…'; }
    try { return await fn(); } catch (e) { toast(e.message, 'err'); } finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
  }

  /** Formulário em janela. fields: [{name,label,type,options,value,step,required,full,hint}] */
  function form({ title, fields, submitLabel, onSubmit, onDelete }) {
    return new Promise((resolve) => {
      const inputs = {};
      const body = h('div', { class: 'form-grid' }, fields.map((f) => {
        let input;
        const v = f.value ?? '';
        if (f.type === 'select') input = h('select', {}, (f.options || []).map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return h('option', { value: val, selected: String(val) === String(v) }, lab); }));
        else if (f.type === 'textarea') input = h('textarea', { rows: f.rows || 3, value: v });
        else if (f.type === 'checkbox') input = h('input', { type: 'checkbox', checked: !!v });
        else if (f.type === 'file') input = h('input', { type: 'file', accept: f.accept || '' });
        else input = h('input', { type: f.type || 'text', value: v, step: f.step || (f.type === 'number' ? 'any' : null), placeholder: f.placeholder || '' });
        if (f.type === 'textarea') input.value = v;
        if (f.required) input.required = true;
        inputs[f.name] = input;
        return h('label', { class: 'field' + (f.full ? ' full' : '') }, h('span', {}, f.label), input, f.hint ? h('small', { class: 'muted' }, f.hint) : null);
      }));
      const close = (val) => { dlg.close(); dlg.remove(); resolve(val); };
      const collect = () => {
        const out = {};
        for (const f of fields) {
          const el = inputs[f.name];
          if (f.type === 'checkbox') out[f.name] = el.checked;
          else if (f.type === 'number') out[f.name] = el.value === '' ? '' : Number(el.value);
          else if (f.type === 'file') out[f.name] = el.files && el.files[0];
          else out[f.name] = el.value.trim();
        }
        return out;
      };
      const saveBtn = h('button', { class: 'btn', type: 'submit' }, submitLabel || 'Salvar');
      const frm = h('form', { method: 'dialog', onsubmit: async (e) => {
        e.preventDefault();
        const vals = collect();
        if (onSubmit) { const ok = await busy(saveBtn, () => onSubmit(vals)); if (ok === false) return; }
        close(vals);
      } },
      h('h3', {}, title), body,
      h('div', { class: 'row end' },
        onDelete ? h('button', { class: 'btn danger ghost', type: 'button', onclick: async (e) => { if (!confirm('Excluir este item?')) return; await busy(e.target, onDelete); close(null); } }, 'Excluir') : null,
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => close(null) }, 'Cancelar'), saveBtn));
      const dlg = h('dialog', { class: 'modal' }, frm);
      document.body.appendChild(dlg);
      dlg.showModal();
    });
  }

  /** Tabela. columns: [{key,label,fmt,align,render}] */
  function table(columns, rows, opts) {
    opts = opts || {};
    if (!rows.length) return h('p', { class: 'muted empty-line' }, opts.empty || 'Nada registrado ainda.');
    return h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, columns.map((c) => h('th', { class: c.align || '' }, c.label)), opts.onEdit ? h('th', {}) : null)),
      h('tbody', {}, rows.map((r) => h('tr', { class: opts.rowClass ? opts.rowClass(r) : '' },
        columns.map((c) => h('td', { class: c.align || '' }, c.render ? c.render(r) : c.fmt ? c.fmt(r[c.key], r) : (r[c.key] ?? ''))),
        opts.onEdit ? h('td', { class: 'right' }, h('button', { class: 'icon-btn sm', type: 'button', title: 'Editar', onclick: () => opts.onEdit(r) }, '✎')) : null))),
      opts.foot ? h('tfoot', {}, opts.foot) : null));
  }

  function kpi(label, value, sub, tone) {
    return h('div', { class: 'card kpi ' + (tone || '') }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, value), sub ? h('div', { class: 'kpi-sub' }, sub) : null);
  }

  function progress(ratio, tone) {
    const r = Math.max(0, Math.min(1, ratio || 0));
    return h('div', { class: 'progress ' + (tone || '') }, h('div', { class: 'bar', style: 'width:' + (r * 100).toFixed(1) + '%' }));
  }

  function tabs(defs, onChange) {
    // defs: [[key,label]]
    const bar = h('div', { class: 'tabs' });
    const select = (k) => { $$('button', bar).forEach((b) => b.classList.toggle('active', b.dataset.k === k)); onChange(k); try { history.replaceState(null, '', '#' + k); } catch (e) {} };
    defs.forEach(([k, l]) => bar.appendChild(h('button', { type: 'button', 'data-k': k, onclick: () => select(k) }, l)));
    const initial = defs.find((d) => d[0] === location.hash.slice(1)) ? location.hash.slice(1) : defs[0][0];
    setTimeout(() => select(initial));
    return bar;
  }

  function section(title, actions, ...content) {
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, title), h('div', { class: 'row' }, actions || [])), ...content);
  }

  /* ---------- gráficos ---------- */
  const charts = new WeakMap();
  function palette() {
    const cs = getComputedStyle(document.documentElement);
    return {
      text: cs.getPropertyValue('--muted').trim(), grid: cs.getPropertyValue('--line').trim(),
      series: ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => cs.getPropertyValue(v).trim())
    };
  }
  function chart(canvas, config) {
    if (!window.Chart) return;
    const p = palette();
    const prev = charts.get(canvas); if (prev) prev.destroy();
    config.data.datasets.forEach((d, i) => {
      const multi = config.type === 'doughnut' || config.type === 'pie';
      const c = d.color || p.series[i % p.series.length];
      if (multi) d.backgroundColor = d.backgroundColor || d.data.map((_, j) => p.series[j % p.series.length]);
      else { d.backgroundColor = d.backgroundColor || (config.type === 'line' ? c + '22' : c); d.borderColor = d.borderColor || c; }
      if (config.type === 'line') { d.tension = d.tension ?? 0.25; d.pointRadius = d.pointRadius ?? 2; d.borderWidth = 2; }
      if (multi) { d.borderWidth = 0; }
    });
    const base = {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { labels: { color: p.text, boxWidth: 10, boxHeight: 10 } },
        tooltip: { callbacks: config.money ? { label: (c) => ' ' + (c.dataset.label ? c.dataset.label + ': ' : '') + brl(c.parsed.y ?? c.parsed) } : {} } },
      scales: (config.type === 'doughnut' || config.type === 'pie') ? {} : {
        x: { ticks: { color: p.text }, grid: { color: p.grid }, stacked: !!config.stacked },
        y: { ticks: { color: p.text, callback: config.money ? (v) => brl(v).replace(',00', '') : undefined }, grid: { color: p.grid }, stacked: !!config.stacked }
      }
    };
    const c = new Chart(canvas, { type: config.type, data: config.data, options: deepMerge(base, config.options || {}) });
    charts.set(canvas, c);
    return c;
  }
  function deepMerge(a, b) {
    for (const k of Object.keys(b)) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]);
      else a[k] = b[k];
    }
    return a;
  }
  function chartBox(height) { return h('div', { class: 'chart', style: 'height:' + (height || 260) + 'px' }, h('canvas')); }

  /* ---------- arquivos ---------- */
  function fileToBase64(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
  }
  function fileToText(file, encoding) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(file, encoding || 'utf-8'); });
  }
  async function compressImage(file, maxW) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const scale = Math.min(1, (maxW || 1400) / img.width);
      const c = h('canvas', { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82).split(',')[1];
    } finally { URL.revokeObjectURL(url); }
  }
  async function upload(folder, file, opts) {
    opts = opts || {};
    const isImg = /^image\//.test(file.type);
    const base64 = isImg && opts.compress !== false ? await compressImage(file) : await fileToBase64(file);
    const mime = isImg && opts.compress !== false ? 'image/jpeg' : (file.type || 'application/octet-stream');
    return (await api('upload', { folder, name: opts.name || file.name, mime, base64 })).file;
  }
  async function openFile(fileId) {
    const f = await api('getFile', { fileId });
    const bin = atob(f.base64); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([arr], { type: f.mime }));
    if (/^image\//.test(f.mime)) {
      const dlg = h('dialog', { class: 'modal wide' }, h('img', { src: url, class: 'preview' }), h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); dlg.remove(); URL.revokeObjectURL(url); } }, 'Fechar')));
      document.body.appendChild(dlg); dlg.showModal();
    } else {
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }

  /* Leitor mínimo de .xlsx (zip + XML), sem bibliotecas: devolve [{name, rows:[[...]]}] */
  async function readXlsx(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Arquivo .xlsx inválido.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    for (let n = 0; n < count; n++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nlen));
      entries[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    const read = async (name) => {
      const e = entries[name]; if (!e) return null;
      const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true);
      const raw = buf.subarray(start, start + e.csize);
      if (e.method === 0) return new TextDecoder().decode(raw);
      const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(ds).text();
    };
    const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
    const shared = [];
    const ssT = await read('xl/sharedStrings.xml');
    if (ssT) xml(ssT).querySelectorAll('si').forEach((si) => shared.push(Array.from(si.querySelectorAll('t')).map((t) => t.textContent).join('')));
    const wb = xml(await read('xl/workbook.xml'));
    const rels = xml(await read('xl/_rels/workbook.xml.rels'));
    const relMap = {};
    rels.querySelectorAll('Relationship').forEach((r) => { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const out = [];
    for (const sh of Array.from(wb.querySelectorAll('sheet'))) {
      const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = relMap[rid] || ''; target = target.replace(/^\//, '');
      if (!target.startsWith('xl/')) target = 'xl/' + target;
      const doc = await read(target); if (!doc) continue;
      const rows = [];
      xml(doc).querySelectorAll('sheetData > row').forEach((row) => {
        const r = [];
        row.querySelectorAll('c').forEach((c) => {
          const ref = c.getAttribute('r') || ''; let col = 0;
          for (const ch of ref.replace(/\d+/g, '')) col = col * 26 + (ch.charCodeAt(0) - 64);
          const t = c.getAttribute('t'); const v = c.querySelector('v'); let val = v ? v.textContent : '';
          if (t === 's') val = shared[+val] || '';
          else if (t === 'inlineStr') val = Array.from(c.querySelectorAll('t')).map((x) => x.textContent).join('');
          else if (t !== 'str' && val !== '' && !isNaN(val)) val = Number(val);
          r[Math.max(0, col - 1)] = val;
        });
        rows.push(Array.from(r, (x) => (x === undefined ? '' : x)));
      });
      out.push({ name: sh.getAttribute('name'), rows });
    }
    return out;
  }
  /** Número de série do Excel → AAAA-MM-DD */
  function excelDate(n) { const d = new Date(Math.round((Number(n) - 25569) * 864e5)); return d.toISOString().slice(0, 10); }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copiado.'); } catch (e) { toast('Não foi possível copiar.', 'err'); }
  }

  async function askAI(prompt, target) {
    target.replaceChildren(h('p', { class: 'muted' }, 'Analisando…'));
    try {
      const { text } = await api('ai', { prompt });
      target.replaceChildren(...String(text || '').split(/\n{2,}/).map((p) => h('p', {}, p.replace(/\*\*/g, ''))));
    } catch (e) { target.replaceChildren(h('p', { class: 'muted' }, e.message)); }
  }

  window.Dash = {
    CONFIG, HUBS, $, $$, h, num, toNum, brl, pct, fmtDate, ym, today, monthLabel, addMonths, sum, groupBy, uid,
    api, store, settings, boot, toast, busy, form, table, kpi, progress, tabs, section, chart, chartBox,
    fileToBase64, fileToText, readXlsx, excelDate, upload, openFile, copy, askAI,
    get user() { return USER; }
  };
})();
