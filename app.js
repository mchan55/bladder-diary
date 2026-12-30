'use strict';

const LS = { cfg: 'bd.cfg', queue: 'bd.queue', recent: 'bd.recent', statsLast: 'bd.statsLast' };
const MAX_RECENT = 25;

const $ = (s) => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let cfg = load(LS.cfg, { url: '', token: '' });
let queue = load(LS.queue, []);    // entries not yet confirmed by the sheet
let recent = load(LS.recent, []);  // newest first, for display/undo
let activeTab = 'stats';
const sel = { void: null, urgency: null, drink: null, vol: null, bedwake: null };
let flushing = false;

/* ---------- Stats definitions ---------- */
const FRAC8 = ['', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'];
const fmtInches = (v) => {
  const whole = Math.floor(v + 1e-9);
  const f = FRAC8[Math.round((v - whole) * 8)];
  return whole + (f ? '-' + f : '') + '"';
};
const STATS = [
  { key: 'weight',  label: 'Weight',  min: 100, max: 200, step: 0.1,   def: 150, fmt: (v) => v.toFixed(1) + ' lb' },
  { key: 'hips',    label: 'Hips',    min: 20,  max: 40,  step: 0.125, def: 30,  fmt: fmtInches },
  { key: 'waist',   label: 'Waist',   min: 20,  max: 40,  step: 0.125, def: 30,  fmt: fmtInches },
  { key: 'ketosis', label: 'Ketosis', min: 0,   max: 40,  step: 0.1,   def: 5,   fmt: (v) => v.toFixed(1) + ' ppm' },
  { key: 'glu',     label: 'Glucose', min: 40,  max: 400, step: 1,     def: 100, fmt: (v) => v + ' mg/dL' },
];
// Values are tracked as integer indexes into each range to avoid float drift.
STATS.forEach((d) => { d.count = Math.round((d.max - d.min) / d.step) + 1; });
const statValue = (d, i) => Math.round((d.min + i * d.step) * 1000) / 1000;
const statIndex = (d, v) => Math.min(d.count - 1, Math.max(0, Math.round((v - d.min) / d.step)));
let statsLast = load(LS.statsLast, {});
const statSel = {}; // key -> index, or null when "not recorded"
STATS.forEach((d) => (statSel[d.key] = null));

const statList = document.getElementById('statList');
STATS.forEach((d) => {
  const row = document.createElement('div');
  row.className = 'stat';
  row.dataset.key = d.key;
  row.innerHTML = `
    <div class="stat-head"><span class="stat-label">${d.label}</span><span class="stat-last"></span></div>
    <button type="button" class="stat-off">Not recorded – tap to record</button>
    <div class="stat-on hidden">
      <button type="button" class="nudge" data-dir="-1" aria-label="Decrease ${d.label}">−</button>
      <select aria-label="${d.label}"></select>
      <button type="button" class="nudge" data-dir="1" aria-label="Increase ${d.label}">+</button>
      <button type="button" class="clear" aria-label="Clear ${d.label}">×</button>
    </div>`;
  const select = row.querySelector('select');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < d.count; i++) frag.appendChild(new Option(d.fmt(statValue(d, i)), i));
  select.appendChild(frag);

  row.querySelector('.stat-off').addEventListener('click', () => {
    statSel[d.key] = statIndex(d, statsLast[d.key] ?? d.def);
    paint();
  });
  select.addEventListener('change', () => { statSel[d.key] = Number(select.value); paint(); });
  row.querySelectorAll('.nudge').forEach((b) => {
    b.addEventListener('click', () => {
      statSel[d.key] = Math.min(d.count - 1, Math.max(0, statSel[d.key] + Number(b.dataset.dir)));
      paint();
    });
  });
  row.querySelector('.clear').addEventListener('click', () => { statSel[d.key] = null; paint(); });
  statList.appendChild(row);
});

function paintStats() {
  STATS.forEach((d) => {
    const row = statList.querySelector(`[data-key="${d.key}"]`);
    const on = statSel[d.key] !== null;
    row.querySelector('.stat-off').classList.toggle('hidden', on);
    row.querySelector('.stat-on').classList.toggle('hidden', !on);
    row.querySelector('.stat-last').textContent = statsLast[d.key] != null ? 'last: ' + d.fmt(statsLast[d.key]) : '';
    if (on) row.querySelector('select').value = String(statSel[d.key]);
  });
}

/* ---------- Option buttons ---------- */
document.querySelectorAll('.grid[data-field]').forEach((grid) => {
  const field = grid.dataset.field;
  const sep = grid.dataset.options.includes('|') ? '|' : ',';
  grid.dataset.options.split(sep).forEach((opt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = opt;
    b.dataset.value = opt;
    b.addEventListener('click', () => {
      sel[field] = sel[field] === opt ? null : opt;
      if (field === 'vol' && sel.vol) $('#volCustom').value = '';
      if (field === 'drink') $('#drinkOther').classList.toggle('hidden', sel.drink !== 'Other beverage');
      paint();
    });
    grid.appendChild(b);
  });
});

$('#volCustom').addEventListener('input', () => {
  if ($('#volCustom').value) sel.vol = null;
  paint();
});
$('#notes').addEventListener('input', paint);

function paint() {
  document.querySelectorAll('.grid[data-field]').forEach((grid) => {
    const v = sel[grid.dataset.field];
    grid.querySelectorAll('button').forEach((b) => b.classList.toggle('selected', b.dataset.value === v));
  });
  paintStats();
  $('#submitBtn').disabled = !buildEntry();
}

/* ---------- Tabs ---------- */
const START_TAB = 'stats';
function selectTab(name) {
  activeTab = name;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  const stats = name === 'stats';
  $('#notesLabel').textContent = stats ? 'Notes' : 'Notes/Medications';
  $('#notes').placeholder = stats ? 'e.g. after breakfast' : 'e.g. tamsulosin 0.4 mg, leaked, etc.';
  paint();
}
document.querySelectorAll('.tabs button').forEach((t) => {
  t.addEventListener('click', () => selectTab(t.dataset.tab));
});

/* ---------- Time override ---------- */
function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
$('#timeBtn').addEventListener('click', () => {
  const inp = $('#timeInput');
  if (inp.classList.contains('hidden')) {
    inp.value = toLocalInput(new Date());
    inp.classList.remove('hidden');
    $('#timeBtn').textContent = 'Use now';
  } else {
    resetTime();
  }
});
function resetTime() {
  $('#timeInput').classList.add('hidden');
  $('#timeInput').value = '';
  $('#timeBtn').textContent = 'Now';
}
function entryTime() {
  const v = $('#timeInput').value;
  if (!$('#timeInput').classList.contains('hidden') && v) {
    const d = new Date(v);
    if (!isNaN(d)) return d.getTime();
  }
  return Date.now();
}

/* ---------- Build / submit ---------- */
function buildEntry() {
  const notes = $('#notes').value.trim();
  const e = { sheet: activeTab === 'stats' ? 'stats' : 'diary', notes };
  switch (activeTab) {
    case 'void':
      if (!sel.void) return null;
      e.void = Number(sel.void);
      if (sel.urgency) e.urgency = Number(sel.urgency);
      break;
    case 'drink': {
      const vol = sel.vol ? Number(sel.vol) : Number($('#volCustom').value);
      if (!sel.drink || !vol || vol <= 0) return null;
      e.drink = sel.drink === 'Other beverage' && $('#drinkOther').value.trim()
        ? $('#drinkOther').value.trim() : sel.drink;
      e.vol = vol;
      break;
    }
    case 'bed':
      if (!sel.bedwake) return null;
      e.bedwake = sel.bedwake;
      break;
    case 'stats': {
      let any = false;
      STATS.forEach((d) => {
        if (statSel[d.key] !== null) { e[d.key] = statValue(d, statSel[d.key]); any = true; }
      });
      if (!any && !notes) return null;
      break;
    }
    case 'note':
      if (!notes) return null;
      break;
  }
  return e;
}

function describe(e) {
  const parts = [];
  if (e.void) parts.push(`Void ${e.void} ml` + (e.urgency ? ` · U${e.urgency}` : ''));
  if (e.drink) parts.push(`${e.drink} ${e.vol} ml`);
  if (e.bedwake) parts.push(e.bedwake);
  STATS.forEach((d) => { if (e.sheet === 'stats' && e[d.key] != null) parts.push(d.label + ' ' + d.fmt(e[d.key])); });
  if (e.notes) parts.push(e.notes);
  return parts.join(' · ');
}

$('#submitBtn').addEventListener('click', () => {
  const e = buildEntry();
  if (!e) return;
  if (!cfg.url || !cfg.token) { openSettings(); toast('Configure the sheet connection first', 'err'); return; }
  e.ts = entryTime();
  e.id = e.ts + '-' + Math.random().toString(36).slice(2, 8);
  if (e.sheet === 'stats') {
    STATS.forEach((d) => { if (e[d.key] != null) statsLast[d.key] = e[d.key]; });
    save(LS.statsLast, statsLast);
  }
  queue.push(e);
  save(LS.queue, queue);
  recent.unshift({ ...e, status: 'pending' });
  recent = recent.slice(0, MAX_RECENT);
  save(LS.recent, recent);
  clearForm();
  renderRecent();
  flush();
});

function clearForm() {
  Object.keys(sel).forEach((k) => (sel[k] = null));
  Object.keys(statSel).forEach((k) => (statSel[k] = null));
  $('#notes').value = '';
  $('#volCustom').value = '';
  $('#drinkOther').value = '';
  $('#drinkOther').classList.add('hidden');
  resetTime();
  paint();
}

/* ---------- Network ---------- */
async function post(payload) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    // text/plain avoids a CORS preflight, which Apps Script does not support.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, token: cfg.token }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!data.ok) throw Object.assign(new Error(data.error || 'Script error'), { fatal: true });
  return data;
}

// An older deployed script ignores `sheet` and would write Stats entries into
// the diary tab, so confirm the script supports the Stats tab before sending one.
let statsSupported = false;
async function ensureStatsSupported() {
  if (statsSupported) return;
  const res = await fetch(cfg.url + (cfg.url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(cfg.token));
  const data = await res.json();
  if (!data.ok) throw Object.assign(new Error(data.error || 'Script error'), { fatal: true });
  const st = data.tabs && data.tabs.stats;
  if (!st) throw Object.assign(new Error('Apps Script is out of date: paste the latest Code.gs and deploy a new version'), { fatal: true });
  if (st.error) throw Object.assign(new Error(st.error), { fatal: true });
  statsSupported = true;
}

async function flush() {
  if (flushing || !queue.length || !cfg.url) return;
  flushing = true;
  try {
    while (queue.length) {
      const e = queue[0];
      const { id, ...payload } = e;
      let data;
      try {
        if (payload.sheet === 'stats') await ensureStatsSupported();
        data = await post({ action: 'append', ...payload });
      } catch (err) {
        toast(err.fatal ? 'Sheet error: ' + err.message : 'Offline – saved, will retry', 'err');
        break;
      }
      queue.shift();
      save(LS.queue, queue);
      const r = recent.find((x) => x.id === id);
      if (r) { r.status = 'ok'; r.row = data.row; r.ts = data.ts; }
      save(LS.recent, recent);
      toast('Saved to sheet (row ' + data.row + ')', 'ok');
    }
  } finally {
    flushing = false;
    renderRecent();
  }
}

async function undo(id) {
  const r = recent.find((x) => x.id === id);
  if (!r) return;
  if (r.status === 'pending') {
    if (!confirm('Discard this unsent entry?')) return;
    queue = queue.filter((q) => q.id !== id);
    save(LS.queue, queue);
  } else {
    if (!confirm(`Delete row ${r.row} from the sheet?\n\n${describe(r)}`)) return;
    try {
      await post({ action: 'undo', sheet: r.sheet || 'diary', row: r.row, ts: r.ts });
    } catch (err) {
      toast('Undo failed: ' + err.message, 'err');
      return;
    }
    // Rows below the deleted one shift up.
    const tab = r.sheet || 'diary';
    recent.forEach((x) => { if ((x.sheet || 'diary') === tab && x.row && x.row > r.row) x.row--; });
  }
  recent = recent.filter((x) => x.id !== id);
  save(LS.recent, recent);
  renderRecent();
  toast('Removed', 'ok');
}

/* ---------- Recent list ---------- */
function renderRecent() {
  const ul = $('#recentList');
  ul.innerHTML = '';
  recent.forEach((r) => {
    const li = document.createElement('li');
    const d = new Date(r.ts);
    const left = document.createElement('div');
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = d.toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '  ';
    left.append(t, document.createTextNode(describe(r)));
    if (r.status === 'pending') {
      const p = document.createElement('div');
      p.className = 'pending';
      p.textContent = 'Not yet sent';
      left.appendChild(p);
    }
    const btn = document.createElement('button');
    btn.textContent = 'Undo';
    btn.addEventListener('click', () => undo(r.id));
    li.append(left, btn);
    ul.appendChild(li);
  });
  $('#queueInfo').textContent = queue.length ? `${queue.length} unsent` : '';
}

/* ---------- Settings ---------- */
function openSettings() {
  $('#cfgUrl').value = cfg.url;
  $('#cfgToken').value = cfg.token;
  $('#cfgStatus').textContent = '';
  showVersion();
  $('#settings').showModal();
}

// The installed version is the name of the service worker's cache (VERSION in sw.js).
async function showVersion() {
  let v = '';
  try { v = (await caches.keys()).filter((k) => k.startsWith('bd-')).sort().pop() || ''; } catch {}
  $('#appVersion').textContent = 'App version: ' + (v || 'not installed yet');
}
$('#settingsBtn').addEventListener('click', openSettings);
$('#cfgSave').addEventListener('click', () => {
  cfg = { url: $('#cfgUrl').value.trim(), token: $('#cfgToken').value.trim() };
  save(LS.cfg, cfg);
  flush();
});
$('#cfgTest').addEventListener('click', async () => {
  const url = $('#cfgUrl').value.trim();
  const token = $('#cfgToken').value.trim();
  $('#cfgStatus').textContent = 'Testing…';
  try {
    const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token));
    const data = await res.json();
    if (!data.ok) {
      $('#cfgStatus').textContent = 'Error: ' + data.error;
    } else if (!data.tabs) {
      $('#cfgStatus').textContent = 'Connected, but the script is out of date. Paste the latest Code.gs and deploy a new version.';
    } else {
      $('#cfgStatus').textContent = Object.values(data.tabs)
        .map((t) => (t.error ? 'Error: ' + t.error : `"${t.name}": last data row ${t.lastRow}`))
        .join(' · ');
    }
  } catch (err) {
    $('#cfgStatus').textContent = 'Failed: ' + err.message + ' (check URL and that the deployment allows "Anyone")';
  }
});

/* ---------- Toast ---------- */
let toastTimer;
function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast ' + kind), 2500);
}

/* ---------- Startup ---------- */
window.addEventListener('online', flush);
document.addEventListener('visibilitychange', () => { if (!document.hidden) flush(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
selectTab(START_TAB);
renderRecent();
if (!cfg.url || !cfg.token) openSettings(); else flush();
