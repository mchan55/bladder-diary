'use strict';

const LS = { cfg: 'bd.cfg', queue: 'bd.queue', recent: 'bd.recent' };
const MAX_RECENT = 25;

const $ = (s) => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let cfg = load(LS.cfg, { url: '', token: '' });
let queue = load(LS.queue, []);    // entries not yet confirmed by the sheet
let recent = load(LS.recent, []);  // newest first, for display/undo
let activeTab = 'void';
const sel = { void: null, urgency: null, drink: null, vol: null, bedwake: null };
let flushing = false;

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
  $('#submitBtn').disabled = !buildEntry();
}

/* ---------- Tabs ---------- */
document.querySelectorAll('.tabs button').forEach((t) => {
  t.addEventListener('click', () => {
    activeTab = t.dataset.tab;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b === t));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + activeTab));
    paint();
  });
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
  const e = { notes };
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
  if (e.notes) parts.push(e.notes);
  return parts.join(' · ');
}

$('#submitBtn').addEventListener('click', () => {
  const e = buildEntry();
  if (!e) return;
  if (!cfg.url || !cfg.token) { openSettings(); toast('Configure the sheet connection first', 'err'); return; }
  e.ts = entryTime();
  e.id = e.ts + '-' + Math.random().toString(36).slice(2, 8);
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

async function flush() {
  if (flushing || !queue.length || !cfg.url) return;
  flushing = true;
  try {
    while (queue.length) {
      const e = queue[0];
      const { id, ...payload } = e;
      let data;
      try {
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
      await post({ action: 'undo', row: r.row, ts: r.ts });
    } catch (err) {
      toast('Undo failed: ' + err.message, 'err');
      return;
    }
    // Rows below the deleted one shift up.
    recent.forEach((x) => { if (x.row && x.row > r.row) x.row--; });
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
  $('#settings').showModal();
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
    $('#cfgStatus').textContent = data.ok
      ? `Connected to tab "${data.sheet}". Last data row: ${data.lastRow}.`
      : 'Error: ' + data.error;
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
paint();
renderRecent();
if (!cfg.url || !cfg.token) openSettings(); else flush();
