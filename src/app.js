/* Regimental Duty Roster - renderer (vanilla JS) */
(function () {
  'use strict';
  const G = window.RosterGen;
  const api = window.api || { // browser fallback (localStorage) so the page also works outside Electron
    load: async () => { try { return JSON.parse(localStorage.getItem('roster-data')); } catch (e) { return null; } },
    save: async (d) => localStorage.setItem('roster-data', JSON.stringify(d)),
    dataPath: async () => 'browser localStorage',
    saveFile: async ({ content, defaultName }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content])); a.download = defaultName; a.click(); return defaultName; },
    openFile: async () => null,
    getVersion: async () => '1.3.2',
    getUpdateStatus: async () => ({ state: 'idle', current: '1.3.2', message: '' }),
    checkForUpdates: async () => ({ state: 'error', message: 'could not check for updates' }),
    installUpdate: async () => ({ ok: false }),
    onUpdateStatus: () => function () {}
  };
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const DAYS = G.DAY_NAMES;
  let state = null;
  let lastResult = null;
  let historySelection = null;
  let importPreview = null;

  // ---------- persistence ----------
  let saveTimer = null;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => api.save(state), 250); }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }

  function normalise(d) {
    const seed = RosterSeed.create();
    if (!d) d = JSON.parse(JSON.stringify(seed));
    ['personnel', 'posts', 'statuses'].forEach(k => { if (!Array.isArray(d[k])) d[k] = JSON.parse(JSON.stringify(seed[k])); });
    if (!d.history || typeof d.history !== 'object' || Array.isArray(d.history)) d.history = {};
    d.posts.forEach(p => {
      if (p.id === 'forensic') p.twentyFourHour = false;
      else if (G.TWENTY_FOUR_HOUR_POSTS[p.id]) p.twentyFourHour = true;
      else if (typeof p.twentyFourHour !== 'boolean') p.twentyFourHour = false;
    });
    d.lastWeekend = d.lastWeekend || { fri: null, ids: [] };
    d.settings = Object.assign({ weekendIncludesFriday: true, avoidBackToBack: true }, d.settings || {});
    d.current = Object.assign({ start: seed.current.start, end: seed.current.end, seed: 1, assignments: {}, pins: {} }, d.current || {});
    RosterMigrate.migrate(d);
    return d;
  }

  // ---------- helpers ----------
  const person = (id) => state.personnel.find(p => p.id === id);
  const name = (id) => G.displayName(person(id));
  const shortName = (p) => p.rank + ' ' + p.name;
  function sortedPeople(list) {
    const order = { sgt: 0, cpl: 1, pte: 2, offr: 3 };
    return list.slice().sort((a, b) => (order[G.rankGroup(a.rank)] - order[G.rankGroup(b.rank)]) || a.name.localeCompare(b.name));
  }
  function periodDates() { return G.dateRange(state.current.start, state.current.end); }
  function input(extra) {
    return Object.assign({
      personnel: state.personnel, posts: state.posts, statuses: state.statuses, history: state.history,
      lastWeekend: state.lastWeekend, settings: state.settings,
      startDate: state.current.start, endDate: state.current.end, pins: state.current.pins, seed: state.current.seed
    }, extra || {});
  }
  function ensureGrid() {
    const A = state.current.assignments;
    const out = {};
    periodDates().forEach(d => {
      out[d] = {};
      state.posts.forEach(post => {
        if (!G.postActiveOn(post, d) || !(post.slots > 0)) return;
        const prev = (A[d] && A[d][post.id]) || [];
        out[d][post.id] = Array.from({ length: post.slots }, (_, i) => prev[i] || null);
      });
    });
    state.current.assignments = out;
    return out;
  }
  function pinOf(d, postId, i) { return ((state.current.pins[d] || {})[postId] || [])[i] || null; }
  function setPin(d, postId, i, pid) {
    const P = state.current.pins;
    P[d] = P[d] || {}; P[d][postId] = P[d][postId] || [];
    P[d][postId][i] = pid || null;
    if (!P[d][postId].some(Boolean)) delete P[d][postId];
    if (!Object.keys(P[d]).length) delete P[d];
  }
  function hasDuty(A) {
    return Object.keys(A || {}).some(d => Object.keys(A[d] || {}).some(p => (A[d][p] || []).some(Boolean)));
  }
  function rememberRoster(roster) {
    if (!hasDuty(roster.assignments)) return false;
    return RosterMigrate.archiveRoster(state, roster).archived;
  }
  function tally(assignments, start, end) {
    const counts = {};
    state.personnel.forEach(p => { counts[p.id] = { total: 0, posts: {} }; });
    G.dateRange(start, end).forEach(d => {
      const day = assignments[d] || {};
      state.posts.forEach(post => (day[post.id] || []).forEach(pid => {
        if (!pid || !counts[pid]) return;
        counts[pid].total++;
        counts[pid].posts[post.id] = (counts[pid].posts[post.id] || 0) + 1;
      }));
    });
    return counts;
  }
  function countsTable(counts, prior) {
    const posts = state.posts.filter(p => p.slots > 0);
    let h = '<table class="counts full"><tr><th>Name</th><th>Total</th>' + (prior ? '<th title="Duties in the 14 days before this roster">Recent</th>' : '') + posts.map(p => `<th>${esc(p.name)}</th>`).join('') + '</tr>';
    sortedPeople(state.personnel).forEach(p => {
      const c = (counts && counts[p.id]) || { total: 0, posts: {} };
      if (p.active === false && !c.total) return;
      h += `<tr><td>${esc(shortName(p))}${p.active === false ? ' (inactive)' : ''}</td><td><b>${c.total}</b></td>` +
        (prior ? `<td>${prior[p.id] || 0}</td>` : '') +
        posts.map(po => `<td>${c.posts[po.id] || 0}</td>`).join('') + '</tr>';
    });
    return h + '</table>';
  }
  function readOnlyTable(A, start, end) {
    const posts = state.posts.filter(p => p.slots > 0);
    const dates = G.dateRange(start, end);
    let h = '<thead><tr><th>Date</th>' + posts.map(p => `<th colspan="${p.slots}">${esc(p.name)}</th>`).join('') + '</tr></thead><tbody>';
    dates.forEach(d => {
      const w = G.dow(d);
      h += `<tr class="${w === 5 || w === 6 || w === 0 ? 'weekend' : ''}"><td class="date">${esc(G.label(d))}</td>`;
      posts.forEach(post => {
        const arr = A[d] && A[d][post.id];
        if (!arr) { h += `<td class="na" colspan="${post.slots}">no duty</td>`; return; }
        for (let i = 0; i < post.slots; i++) {
          const pid = arr[i];
          const who = pid ? (person(pid) ? shortName(person(pid)) : pid) : '—';
          h += `<td class="ro">${esc(who)}</td>`;
        }
      });
      h += '</tr>';
    });
    return h + '</tbody>';
  }
  function firstWeekendFri() {
    for (const d of periodDates()) { const f = G.weekendStart(d, Object.assign({}, G.DEFAULT_SETTINGS, state.settings)); if (f) return f; }
    return null;
  }

  // ---------- tabs ----------
  document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    renderAll();
  }));

  // ---------- roster ----------
  function renderRoster() {
    $('#r-start').value = state.current.start; $('#r-end').value = state.current.end; $('#r-seed').value = state.current.seed;
    const A = ensureGrid();
    const res = G.validate(input(), A);
    lastResult = res;
    const cellFlags = {};
    res.warnings.forEach(w => { if (w.date && w.postId != null && w.slot != null) { const k = w.date + '|' + w.postId + '|' + w.slot; const lv = w.level === 'error' ? 'error' : (w.level === 'warn' && w.type !== 'unfilled' ? 'warn' : (w.type === 'unfilled' ? 'unfilled' : '')); if (lv && cellFlags[k] !== 'error') cellFlags[k] = lv; (cellFlags[k + '|msg'] = cellFlags[k + '|msg'] || []).push(w.msg); } });

    const posts = state.posts.filter(p => p.slots > 0);
    let h = '<thead><tr><th>Date</th>' + posts.map(p => `<th colspan="${p.slots}">${esc(p.name)}</th>`).join('') + '</tr></thead><tbody>';
    const active = state.personnel.filter(p => p.active !== false);
    periodDates().forEach(d => {
      const w = G.dow(d);
      h += `<tr class="${w === 5 || w === 6 || w === 0 ? 'weekend' : ''}"><td class="date">${esc(G.label(d))}</td>`;
      posts.forEach(post => {
        if (!A[d][post.id]) { h += `<td class="na" colspan="${post.slots}">no duty</td>`; return; }
        A[d][post.id].forEach((pid, i) => {
          const k = d + '|' + post.id + '|' + i;
          const pinned = !!pinOf(d, post.id, i);
          const flag = cellFlags[k] || '';
          const title = (cellFlags[k + '|msg'] || []).join('\n');
          const elig = sortedPeople(active.filter(p => (p.posts || []).includes(post.id)));
          const others = sortedPeople(state.personnel.filter(p => !elig.includes(p)));
          const opt = (p) => { const st = G.statusOn(p.id, d, state.statuses); return `<option value="${esc(p.id)}"${p.id === pid ? ' selected' : ''}>${esc(shortName(p))}${st ? ' (' + esc(st) + ')' : ''}</option>`; };
          h += `<td class="cell ${pinned ? 'pinned' : ''} ${flag}" title="${esc(title)}"><div class="wrap"><select data-d="${d}" data-p="${esc(post.id)}" data-i="${i}"><option value="">—</option>${elig.map(opt).join('')}${others.length ? '<optgroup label="Not in this post\'s pool">' + others.map(opt).join('') + '</optgroup>' : ''}</select><button class="pin" data-d="${d}" data-p="${esc(post.id)}" data-i="${i}" title="${pinned ? 'Pinned: Generate keeps this. Click to unpin.' : 'Click to pin this choice'}">📌</button></div></td>`;
        });
      });
      h += '</tr>';
    });
    $('#roster-table').innerHTML = h + '</tbody>';
    renderSummary(res);
    const countsEl = $('#duty-counts');
    if (countsEl) countsEl.innerHTML = '<h3>Duty count</h3>' + countsTable(res.counts, res.priorCount) + '<p class="hint">Total is this roster. Recent is the previous 14 days, which is included when balancing. Each person is steered toward the post they have done least.</p>';
    renderWeekend();
  }

  $('#roster-table').addEventListener('change', (e) => {
    const s = e.target; if (s.tagName !== 'SELECT') return;
    const { d, p, i } = s.dataset; const v = s.value || null;
    state.current.assignments[d][p][+i] = v;
    setPin(d, p, +i, v);
    save(); renderRoster();
  });
  $('#roster-table').addEventListener('click', (e) => {
    const b = e.target.closest('.pin'); if (!b) return;
    const { d, p, i } = b.dataset;
    if (pinOf(d, p, +i)) setPin(d, p, +i, null);
    else { const v = state.current.assignments[d][p][+i]; if (!v) return toast('Pick a name first'); setPin(d, p, +i, v); }
    save(); renderRoster();
  });

  function renderSummary(res) {
    const posts = state.posts.filter(p => p.slots > 0);
    const errs = res.warnings.filter(w => w.level === 'error'), warns = res.warnings.filter(w => w.level === 'warn'), infos = res.warnings.filter(w => w.level === 'info');
    let h = '<h3>Duties this period</h3><table class="counts"><tr><th>Name</th><th>Total</th>' + posts.map(p => `<th title="${esc(p.name)}">${esc(p.name.replace('Moran ', '').slice(0, 6))}</th>`).join('') + '<th title="Fri/Sat/Sun duties">Wknd</th></tr>';
    sortedPeople(state.personnel.filter(p => p.active !== false)).forEach(p => {
      const c = res.counts[p.id] || { total: 0, posts: {}, weekend: 0 };
      const f = res.fairness[G.rankGroup(p.rank)];
      const cls = f && (p.posts || []).length ? (c.total > Math.ceil(f.mean) ? 'hi' : (c.total < Math.floor(f.mean) ? 'lo' : '')) : '';
      h += `<tr class="${cls}"><td>${esc(shortName(p))}</td><td><b>${c.total}</b></td>` + posts.map(po => `<td>${c.posts[po.id] || ''}</td>`).join('') + `<td>${c.weekend || ''}</td></tr>`;
    });
    h += '</table>';
    const fr = Object.keys(res.fairness).map(g => `${G.GROUP_LABEL[g] || g}: avg ${res.fairness[g].mean} (min ${res.fairness[g].min}, max ${res.fairness[g].max})`).join('<br>');
    h += `<p class="hint">${fr}</p>`;
    if (res.departmentReport && res.departmentReport.length) {
      h += '<h3>Departments by day</h3>';
      res.departmentReport.forEach(r => {
        h += `<p class="hint"><b>${esc(G.label(r.date))}:</b> ${r.represented.length ? r.represented.map(esc).join(', ') : '—'}</p>`;
      });
    }
    res.weekendReport.forEach(r => {
      const nm = (ids) => ids.map(id => { const p = person(id); return p ? esc(shortName(p)) : id; }).join(', ') || '—';
      h += `<h3>Weekend ${esc(G.label(r.fri))}</h3><p class="hint"><b>Full Fri–Sun off:</b> ${nm(r.fullOff)}<br><b>Sat–Sun off only:</b> ${nm(r.coreOnly)}<br><b>Could not get weekend:</b> ${nm(r.notGiven)}</p>`;
    });
    h += `<h3>Warnings</h3>`;
    if (!errs.length && !warns.length) h += '<p class="ok">✔ No rule violations</p>';
    h += '<ul class="warns">' + errs.concat(warns, infos).map(w => `<li class="${w.level}">${esc(w.msg)}</li>`).join('') + '</ul>';
    $('#summary').innerHTML = h;
  }

  function readPeriod() {
    const s = $('#r-start').value, e = $('#r-end').value;
    if (!s || !e || e < s) { toast('Check the From / To dates'); return false; }
    if (G.dateRange(s, e).length > 62) { toast('Maximum 62 days at a time'); return false; }
    state.current.start = s; state.current.end = e; state.current.seed = Math.max(1, parseInt($('#r-seed').value, 10) || 1);
    return true;
  }
  function generate() {
    if (!readPeriod()) return;
    ensureLastWeekend();
    const btn = $('#btn-generate'); btn.disabled = true; btn.textContent = 'Working…';
    const previous = { start: state.current.start, end: state.current.end, assignments: JSON.parse(JSON.stringify(ensureGrid())) };
    setTimeout(() => {
      try {
        if (hasDuty(previous.assignments)) rememberRoster(previous);
        const res = G.generate(input());
        state.current.assignments = res.assignments;
        rememberRoster({ start: state.current.start, end: state.current.end, assignments: state.current.assignments });
        save(); renderRoster();
        const e = res.warnings.filter(w => w.level === 'error').length, w = res.warnings.filter(w => w.level === 'warn').length;
        toast(`Roster generated: ${e} errors, ${w} warnings`);
      } finally { btn.disabled = false; btn.textContent = 'Generate'; }
    }, 20);
  }
  $('#btn-generate').addEventListener('click', generate);
  $('#btn-reshuffle').addEventListener('click', () => { $('#r-seed').value = (parseInt($('#r-seed').value, 10) || 1) + 1; generate(); });
  ['#r-start', '#r-end'].forEach(s => $(s).addEventListener('change', () => { if (readPeriod()) { save(); renderRoster(); } }));
  $('#r-seed').addEventListener('change', () => { readPeriod(); save(); });
  $('#btn-clear-unpinned').addEventListener('click', () => {
    const A = state.current.assignments;
    Object.keys(A).forEach(d => Object.keys(A[d]).forEach(p => A[d][p] = A[d][p].map((x, i) => pinOf(d, p, i) || null)));
    save(); renderRoster();
  });
  $('#btn-clear-all').addEventListener('click', () => {
    if (!confirm('Clear every cell and every pin in this period?')) return;
    periodDates().forEach(d => { delete state.current.pins[d]; });
    state.current.assignments = {}; save(); renderRoster();
  });
  $('#btn-history').addEventListener('click', () => {
    if (!readPeriod()) return;
    const added = rememberRoster({ start: state.current.start, end: state.current.end, assignments: ensureGrid() });
    save();
    toast(added ? 'Saved. Older rosters were kept.' : 'This roster is already in Previous rosters.');
  });

  // CSV (grid layout, opens in Excel)
  $('#btn-csv').addEventListener('click', async () => {
    const A = ensureGrid();
    const posts = state.posts.filter(p => p.slots > 0);
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['Date', 'Day'];
    posts.forEach(p => { for (let i = 0; i < p.slots; i++) head.push(p.slots > 1 ? `${p.name} ${i + 1}` : p.name); });
    const rows = [head.map(q).join(',')];
    periodDates().forEach(d => {
      const [y, m, dd] = d.split('-');
      const r = [`${dd}/${m}/${y}`, DAYS[G.dow(d)]];
      posts.forEach(p => { for (let i = 0; i < p.slots; i++) r.push(A[d][p.id] ? (A[d][p.id][i] ? name(A[d][p.id][i]) : '') : 'no duty'); });
      rows.push(r.map(q).join(','));
    });
    rows.push(''); rows.push([q('Name'), q('Total duties')].concat(posts.map(p => q(p.name))).join(','));
    const res = G.validate(input(), A);
    sortedPeople(state.personnel.filter(p => p.active !== false)).forEach(p => { const c = res.counts[p.id]; rows.push([q(G.displayName(p)), c.total].concat(posts.map(po => c.posts[po.id] || 0)).join(',')); });
    const f = await api.saveFile({ content: '\ufeff' + rows.join('\r\n'), defaultName: `duty-roster_${state.current.start}_to_${state.current.end}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (f) toast('Saved ' + f);
  });

  // Print
  $('#btn-print').addEventListener('click', () => {
    const A = ensureGrid();
    const posts = state.posts.filter(p => p.slots > 0);
    const dates = periodDates();
    let h = `<h1>REGIMENTAL GUARD DUTY ROSTER</h1><p>${esc(G.label(dates[0]))} to ${esc(G.label(dates[dates.length - 1]))}</p><table><thead><tr><th>Date</th>${posts.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>`;
    dates.forEach(d => {
      h += `<tr><td><b>${esc(G.label(d))}</b></td>` + posts.map(p => `<td>${A[d][p.id] ? A[d][p.id].map(id => id ? esc(name(id)) : '—').join('<br>') : '<i>no duty</i>'}</td>`).join('') + '</tr>';
    });
    h += '</tbody></table><div class="sig"><span>Prepared by: ____________________</span><span>Approved by: ____________________</span><span>Date: ____________</span></div>';
    $('#print-area').innerHTML = h;
    window.print();
  });
  async function exportAssignments(A, start, end) {
    const posts = state.posts.filter(p => p.slots > 0);
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['Date', 'Day'];
    posts.forEach(p => { for (let i = 0; i < p.slots; i++) head.push(p.slots > 1 ? `${p.name} ${i + 1}` : p.name); });
    const rows = [head.map(q).join(',')];
    G.dateRange(start, end).forEach(d => {
      const [y, m, dd] = d.split('-');
      const r = [`${dd}/${m}/${y}`, DAYS[G.dow(d)]];
      posts.forEach(p => { for (let i = 0; i < p.slots; i++) r.push(A[d] && A[d][p.id] ? (A[d][p.id][i] ? name(A[d][p.id][i]) : '') : 'no duty'); });
      rows.push(r.map(q).join(','));
    });
    const counts = tally(A, start, end);
    rows.push(''); rows.push([q('Name'), q('Total duties')].concat(posts.map(p => q(p.name))).join(','));
    sortedPeople(state.personnel).forEach(p => { const c = counts[p.id]; if (p.active === false && !c.total) return; rows.push([q(G.displayName(p)), c.total].concat(posts.map(po => c.posts[po.id] || 0)).join(',')); });
    const f = await api.saveFile({ content: '\ufeff' + rows.join('\r\n'), defaultName: `duty-roster_${start}_to_${end}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (f) toast('Saved ' + f);
  }
  function printAssignments(A, start, end) {
    const posts = state.posts.filter(p => p.slots > 0);
    const dates = G.dateRange(start, end);
    if (!dates.length) return;
    let h = `<h1>REGIMENTAL GUARD DUTY ROSTER</h1><p>${esc(G.label(dates[0]))} to ${esc(G.label(dates[dates.length - 1]))}</p><table><thead><tr><th>Date</th>${posts.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>`;
    dates.forEach(d => {
      h += `<tr><td><b>${esc(G.label(d))}</b></td>` + posts.map(p => `<td>${A[d] && A[d][p.id] ? A[d][p.id].map(id => id ? esc(name(id)) : '—').join('<br>') : '<i>no duty</i>'}</td>`).join('') + '</tr>';
    });
    h += '</tbody></table><div class="sig"><span>Prepared by: ____________________</span><span>Approved by: ____________________</span><span>Date: ____________</span></div>';
    $('#print-area').innerHTML = h;
    window.print();
  }
  const histCsv = $('#btn-history-csv'), histPrint = $('#btn-history-print');
  if (histCsv) histCsv.addEventListener('click', () => { const r = selectedRoster(); if (!r) return toast('Select a roster'); exportAssignments(r.assignments || {}, r.start, r.end); });
  if (histPrint) histPrint.addEventListener('click', () => { const r = selectedRoster(); if (!r) return toast('Select a roster'); printAssignments(r.assignments || {}, r.start, r.end); });

  function lookupImportPerson(id, prepared) {
    return state.personnel.find(p => p.id === id) || (prepared.unknown || []).find(p => p.id === id) || null;
  }
  function showImportDialog(prepared) {
    importPreview = prepared;
    const range = $('#import-range');
    if (range) range.textContent = G.label(prepared.start) + ' – ' + G.label(prepared.end) + ' (' + prepared.dates.length + (prepared.dates.length === 1 ? ' day, ' : ' days, ') + prepared.rowCount + ' rows). Rule breaches are listed below. The roster is still saved.';
    const errEl = $('#import-errors');
    if (errEl) errEl.innerHTML = prepared.errors.length ? '<ul class="warns">' + prepared.errors.map(m => `<li class="warn">${esc(m)}</li>`).join('') + '</ul>' : '';
    const warnEl = $('#import-warnings');
    if (warnEl) {
      let html = prepared.warnings.length
        ? '<h3>Rule breaches in this file</h3><ul class="warns">' + prepared.warnings.map(w => `<li class="warn">${esc(w.msg)}</li>`).join('') + '</ul>'
        : '<p class="ok">No rule breaches in this file.</p>';
      if (prepared.overlapDates.length) html += '<p class="hint"><b>Already saved:</b> ' + prepared.overlapDates.map(d => esc(G.label(d))).join(', ') + '. Saving replaces those dates.</p>';
      warnEl.innerHTML = html;
    }
    const postById = {};
    state.posts.forEach(p => { postById[p.id] = p; });
    let rows = '';
    let lastDate = '';
    prepared.dates.forEach(d => {
      const day = prepared.assignments[d] || {};
      const ids = state.posts.map(p => p.id).concat(Object.keys(day).filter(id => !state.posts.some(p => p.id === id)));
      ids.forEach(postId => {
        const post = postById[postId] || { id: postId, name: postId };
        (day[postId] || []).forEach(pid => {
          const p = lookupImportPerson(pid, prepared) || {};
          const neu = String(pid).indexOf('pending:') === 0;
          rows += `<tr><td>${lastDate === d ? '' : esc(G.label(d))}</td><td>${esc(post.name)}</td><td>${esc(p.svc || '')}</td><td>${esc(p.rank || '')}</td><td>${esc(p.name || pid)}${neu ? ' (new)' : ''}</td></tr>`;
          lastDate = d;
        });
      });
    });
    const table = $('#import-table');
    if (table) table.innerHTML = '<tr><th>Date</th><th>Post</th><th>Service no</th><th>Rank</th><th>Name</th></tr>' + rows;
    const unk = $('#import-unknown');
    const addLabel = $('#import-add-label');
    if (!prepared.unknown.length) {
      if (unk) unk.innerHTML = '<p class="hint">Everyone in the file is already in personnel.</p>';
      if (addLabel) addLabel.hidden = true;
    } else {
      if (unk) unk.innerHTML = '<h3>Not in personnel yet</h3><ul>' + prepared.unknown.map(p => {
        const postNames = (p.posts || []).map(id => (postById[id] && postById[id].name) || id).join(', ');
        return '<li>' + esc([p.svc, p.rank, p.name].filter(Boolean).join(' ')) + ' — ' + esc(postNames || 'no post') + '</li>';
      }).join('') + '</ul><p class="hint">CSOC and DC/CCTV are ticked when this file shows the person on that post. Any other post they stood is ticked too. Department is left blank. Rank, posts and department can be edited later on Personnel.</p>';
      if (addLabel) addLabel.hidden = false;
      const box = $('#import-add-people'); if (box) box.checked = true;
    }
    const dlg = $('#import-dialog');
    if (dlg) dlg.hidden = false;
  }
  function hideImport() { const dlg = $('#import-dialog'); if (dlg) dlg.hidden = true; importPreview = null; }
  async function chooseImport() {
    if (!state) return toast('Still loading');
    if (!window.RosterCsv) return toast('Import is not available');
    const txt = await api.openFile({ filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (txt == null || txt === '') return;
    let prepared;
    try { prepared = RosterCsv.prepareImport(txt, state, { ranks: G.RANKS }); }
    catch (e) { toast('Could not read that CSV'); return; }
    if (!prepared.ok) return toast((prepared.errors && prepared.errors[0]) || 'Could not read that CSV');
    document.querySelector('nav button[data-tab="history"]').click();
    showImportDialog(prepared);
  }
  function confirmImport() {
    const prepared = importPreview;
    if (!prepared) return;
    const add = !prepared.unknown.length || $('#import-add-people').checked;
    if (prepared.overlapDates.length) {
      const n = prepared.overlapDates.length;
      const span = G.label(prepared.overlapDates[0]) + (n > 1 ? ' to ' + G.label(prepared.overlapDates[n - 1]) : '');
      if (!confirm('Replace saved duties on ' + n + (n === 1 ? ' date (' : ' dates (') + span + ')? The imported roster is kept even where it breaks a rule.')) return;
    }
    if (hasDuty(state.current.assignments)) rememberRoster({ start: state.current.start, end: state.current.end, assignments: state.current.assignments });
    const result = RosterCsv.commitImport(state, prepared, { addUnknown: add, idFactory: () => uid('p') });
    if (!result.ok) return toast(result.message);
    const len = Math.max(1, Math.min(62, G.dateRange(state.current.start, state.current.end).length || 8));
    if (result.nextStart) {
      state.current.start = result.nextStart;
      state.current.end = G.addDays(result.nextStart, len - 1);
      state.current.assignments = {};
      state.current.pins = {};
    }
    historySelection = result.roster.id;
    save();
    hideImport();
    renderAll();
    toast('Imported ' + G.label(result.roster.start) + ' – ' + G.label(result.roster.end) + '. Next roster starts ' + G.label(result.nextStart) + '.');
  }
  function generateNext() {
    if (!state) return toast('Still loading');
    const next = window.RosterCsv && RosterCsv.nextStart(state);
    if (!next) return toast('No saved or imported duty yet');
    if (hasDuty(state.current.assignments)) rememberRoster({ start: state.current.start, end: state.current.end, assignments: state.current.assignments });
    const len = Math.max(1, Math.min(62, G.dateRange(state.current.start, state.current.end).length || 8));
    state.current.start = next;
    state.current.end = G.addDays(next, len - 1);
    state.current.assignments = {};
    state.current.pins = {};
    save();
    document.querySelector('nav button[data-tab="roster"]').click();
    generate();
  }
  async function exportRosterCsv(assignments, start, end) {
    if (!window.RosterCsv) return toast('Export is not available');
    const content = RosterCsv.toCsv(assignments, state.personnel, state.posts);
    const f = await api.saveFile({ content: content, defaultName: 'duty-roster_' + start + '_to_' + end + '.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (f) toast('Saved ' + f);
  }
  const importBtn = $('#btn-import-roster'), histImport = $('#btn-history-import');
  if (importBtn) importBtn.addEventListener('click', chooseImport);
  if (histImport) histImport.addEventListener('click', chooseImport);
  const importCancel = $('#import-cancel'), importConfirm = $('#import-confirm');
  if (importCancel) importCancel.addEventListener('click', hideImport);
  if (importConfirm) importConfirm.addEventListener('click', confirmImport);
  const exportRows = $('#btn-export-rows');
  if (exportRows) exportRows.addEventListener('click', () => { if (!readPeriod()) return; exportRosterCsv(ensureGrid(), state.current.start, state.current.end); });
  const histExportRows = $('#btn-history-export-rows');
  if (histExportRows) histExportRows.addEventListener('click', () => { const r = selectedRoster(); if (!r) return toast('Select a roster'); exportRosterCsv(r.assignments || {}, r.start, r.end); });
  const nextBtn = $('#btn-next-roster'), nextHist = $('#btn-next-from-history');
  if (nextBtn) nextBtn.addEventListener('click', generateNext);
  if (nextHist) nextHist.addEventListener('click', generateNext);

  // ---------- availability ----------
  function renderStatus() {
    const ppl = sortedPeople(state.personnel);
    $('#s-person').innerHTML = ppl.map(p => `<option value="${esc(p.id)}">${esc(G.displayName(p))}</option>`).join('');
    $('#s-type').innerHTML = G.STATUS_TYPES.map(t => `<option>${t}</option>`).join('');
    if (!$('#s-from').value) $('#s-from').value = state.current.start;
    if (!$('#s-to').value) $('#s-to').value = state.current.end;
    const list = state.statuses.slice().sort((a, b) => a.from.localeCompare(b.from));
    $('#status-table').innerHTML = '<tr><th>Name</th><th>Status</th><th>From</th><th>To</th><th>Note</th><th></th></tr>' +
      (list.length ? list.map(s => `<tr><td>${esc(name(s.personId))}</td><td>${esc(s.type)}</td><td>${esc(s.from)}</td><td>${esc(s.to)}</td><td>${esc(s.note || '')}</td><td><button data-del="${esc(s.id)}" class="danger">Remove</button></td></tr>`).join('') : '<tr><td colspan="6" class="hint">Everyone is available.</td></tr>');
    const dates = periodDates();
    let h = '<thead><tr><th>Name</th>' + dates.map(d => `<th>${esc(G.label(d).slice(0, 9))}</th>`).join('') + '</tr></thead><tbody>';
    ppl.filter(p => p.active !== false).forEach(p => {
      h += `<tr><td style="text-align:left">${esc(shortName(p))}</td>` + dates.map(d => { const st = G.statusOn(p.id, d, state.statuses); return st ? `<td class="st-${st.replace(' ', '')}" title="${esc(st)}">${esc(st === 'Sick Off' ? 'S' : st[0])}</td>` : '<td>✓</td>'; }).join('') + '</tr>';
    });
    $('#avail-table').innerHTML = h + '</tbody>';
  }
  $('#btn-add-status').addEventListener('click', () => {
    const s = { id: uid('s'), personId: $('#s-person').value, type: $('#s-type').value, from: $('#s-from').value, to: $('#s-to').value || $('#s-from').value, note: $('#s-note').value.trim() };
    if (!s.personId || !s.from) return toast('Pick a person and a start date');
    if (s.to < s.from) return toast('"To" is before "From"');
    state.statuses.push(s); $('#s-note').value = ''; save(); renderStatus(); toast(`${name(s.personId)}: ${s.type} ${s.from} → ${s.to}`);
  });
  $('#status-table').addEventListener('click', (e) => {
    const id = e.target.dataset.del; if (!id) return;
    state.statuses = state.statuses.filter(s => s.id !== id); save(); renderStatus();
  });

  // ---------- personnel ----------
  function renderPersonnel() {
    const posts = state.posts;
    const depts = [...new Set(state.personnel.map(p => (p.department || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const list = $('#dept-list'); if (list) list.innerHTML = depts.map(d => `<option value="${esc(d)}"></option>`).join('');
    let h = '<tr><th>Service No</th><th>Rank</th><th>Name</th><th>Department</th><th>Active</th>' + posts.map(p => `<th>${esc(p.name)}</th>`).join('') + '<th></th></tr>';
    sortedPeople(state.personnel).forEach(p => {
      h += `<tr data-id="${esc(p.id)}"><td><input type="text" data-f="svc" value="${esc(p.svc || '')}" style="width:90px"></td>` +
        `<td><select data-f="rank">${G.RANKS.map(r => `<option${r === p.rank ? ' selected' : ''}>${r}</option>`).join('')}</select></td>` +
        `<td><input type="text" data-f="name" value="${esc(p.name)}"></td>` +
        `<td><input type="text" data-f="department" list="dept-list" value="${esc(p.department || '')}" placeholder="Optional"></td>` +
        `<td><input type="checkbox" data-f="active"${p.active !== false ? ' checked' : ''}></td>` +
        posts.map(po => `<td><input type="checkbox" data-post="${esc(po.id)}"${(p.posts || []).includes(po.id) ? ' checked' : ''}></td>`).join('') +
        `<td><button class="danger" data-del="1">Remove</button></td></tr>`;
    });
    $('#personnel-table').innerHTML = h;
  }
  $('#personnel-table').addEventListener('change', (e) => {
    const tr = e.target.closest('tr'); if (!tr || !tr.dataset.id) return;
    const p = person(tr.dataset.id); const t = e.target;
    if (t.dataset.post) { p.posts = p.posts || []; if (t.checked) { if (!p.posts.includes(t.dataset.post)) p.posts.push(t.dataset.post); } else p.posts = p.posts.filter(x => x !== t.dataset.post); }
    else if (t.dataset.f === 'active') p.active = t.checked;
    else if (t.dataset.f) p[t.dataset.f] = t.value.trim();
    save();
  });
  $('#personnel-table').addEventListener('click', (e) => {
    if (!e.target.dataset.del) return;
    const tr = e.target.closest('tr'); const p = person(tr.dataset.id);
    if (!confirm(`Remove ${G.displayName(p)}? Their pins and leave entries will be removed too.`)) return;
    state.personnel = state.personnel.filter(x => x.id !== p.id);
    state.statuses = state.statuses.filter(s => s.personId !== p.id);
    Object.keys(state.current.pins).forEach(d => Object.keys(state.current.pins[d]).forEach(po => { state.current.pins[d][po] = state.current.pins[d][po].map(x => x === p.id ? null : x); }));
    Object.values(state.current.assignments).forEach(day => Object.keys(day).forEach(po => { day[po] = day[po].map(x => x === p.id ? null : x); }));
    save(); renderPersonnel();
  });
  $('#btn-add-person').addEventListener('click', () => {
    const p = { id: uid('p'), svc: '', rank: 'Sgt', name: 'New', posts: ['gate', 'admin'].filter(id => state.posts.some(x => x.id === id)), active: true };
    state.personnel.push(p); save(); renderPersonnel();
    const inp = document.querySelector(`#personnel-table tr[data-id="${p.id}"] input[data-f="name"]`); if (inp) { inp.focus(); inp.select(); }
  });

  // ---------- last weekend ----------
  function prevFri() { const f = firstWeekendFri(); return f ? G.addDays(f, -7) : null; }
  function idsOnWeekend(fri) {
    const S = Object.assign({}, G.DEFAULT_SETTINGS, state.settings);
    const ids = new Set();
    G.weekendDays(fri, S).forEach(d => Object.values(state.history[d] || {}).forEach(arr => (arr || []).forEach(id => { if (id) ids.add(id); })));
    return [...ids];
  }
  function ensureLastWeekend() {
    const pf = prevFri();
    if (!pf) return null;
    if (!state.lastWeekend || state.lastWeekend.fri !== pf || !Array.isArray(state.lastWeekend.ids)) {
      state.lastWeekend = { fri: pf, ids: idsOnWeekend(pf), edited: false };
      save();
    }
    return pf;
  }
  function weekendBox(ids) {
    return sortedPeople(state.personnel).map(p => `<label><input type="checkbox" value="${esc(p.id)}"${ids.includes(p.id) ? ' checked' : ''}> ${esc(G.displayName(p))}${p.active === false ? ' (inactive)' : ''}</label>`).join('');
  }
  function renderWeekend() {
    const pf = ensureLastWeekend();
    const label = $('#wk-label'), panelLabel = $('#wk-panel-label'), list = $('#wk-list'), panel = $('#wk-panel');
    if (!pf) {
      if (label) label.textContent = 'The roster period has no weekend.';
      if (panelLabel) panelLabel.textContent = 'The roster period has no weekend.';
      if (list) list.innerHTML = '';
      if (panel) panel.innerHTML = '';
      return;
    }
    const days = G.weekendDays(pf, Object.assign({}, G.DEFAULT_SETTINGS, state.settings));
    const text = `Previous weekend <b>${esc(days.map(G.label).join(', '))}</b>. Ticked people get Fri–Sun off where there are enough other people. Unticked people can work the weekend.`;
    if (label) label.innerHTML = text;
    if (panelLabel) panelLabel.innerHTML = text;
    const html = weekendBox(state.lastWeekend.ids);
    if (list) list.innerHTML = html;
    if (panel) panel.innerHTML = html;
  }
  function setWeekendFrom(container) {
    const pf = prevFri(); if (!pf || !container) return;
    state.lastWeekend = { fri: pf, ids: [...container.querySelectorAll('input:checked')].map(i => i.value), edited: true };
    save(); renderWeekend();
  }
  function refillWeekend() {
    const pf = prevFri(); if (!pf) return;
    const ids = idsOnWeekend(pf);
    state.lastWeekend = { fri: pf, ids, edited: true };
    save(); renderWeekend();
    toast(ids.length ? `Ticked ${ids.length} from saved history` : 'Nothing found in saved history for that weekend');
  }
  $('#wk-list').addEventListener('change', (e) => setWeekendFrom(e.currentTarget));
  const wkPanel = $('#wk-panel'); if (wkPanel) wkPanel.addEventListener('change', (e) => setWeekendFrom(e.currentTarget));
  $('#btn-wk-derive').addEventListener('click', refillWeekend);
  const wkPanelDerive = $('#btn-wk-panel-derive'); if (wkPanelDerive) wkPanelDerive.addEventListener('click', refillWeekend);
  $('#btn-wk-clear').addEventListener('click', () => { const pf = prevFri(); if (!pf) return; state.lastWeekend = { fri: pf, ids: [], edited: true }; save(); renderWeekend(); });
  const wkPanelClear = $('#btn-wk-panel-clear'); if (wkPanelClear) wkPanelClear.addEventListener('click', () => { const pf = prevFri(); if (!pf) return; state.lastWeekend = { fri: pf, ids: [], edited: true }; save(); renderWeekend(); });

  // ---------- posts & rules ----------
  function renderPosts() {
    $('#posts-list').innerHTML = state.posts.map(p => `<div class="post-card" data-id="${esc(p.id)}">
      <label>Name <input type="text" data-f="name" value="${esc(p.name)}" style="width:160px"></label>
      <label>Slots/day <input type="number" data-f="slots" min="0" max="10" value="${p.slots}" style="width:55px"></label>
      <span>Days: ${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" data-day="${d}"${(p.days || []).includes(d) ? ' checked' : ''}>${DAYS[d]}</label>`).join(' ')}</span>
      ${p.id === 'forensic'
        ? '<span class="hint">Day duty — may do Moran Gate or Moran Admin Block the next day</span>'
        : (G.TWENTY_FOUR_HOUR_POSTS[p.id]
          ? '<span class="hint">24-hour duty — off every post the next day</span>'
          : `<label title="24-hour duty: this person is off every post the next day"><input type="checkbox" data-f="twentyFourHour"${p.twentyFourHour ? ' checked' : ''}> 24-hour duty (next day off)</label>`)}
      <label title="Soft preference for a day duty. A 24-hour duty always requires the next day off, even if this is ticked."><input type="checkbox" data-f="allowBackToBack"${p.allowBackToBack ? ' checked' : ''}> Back-to-back days allowed</label>
      <label>Rank preference per slot <input type="text" data-f="composition" value="${esc((p.composition || []).join(','))}" style="width:110px" placeholder="any"></label>
      <span class="hint">${state.personnel.filter(x => x.active !== false && (x.posts || []).includes(p.id)).length} eligible</span>
      <button class="danger" data-del="1">Delete post</button></div>`).join('');
    const S = state.settings;
    $('#rules').innerHTML = `
      <p class="rule-note"><b>24-hour duties (hard rule).</b> Moran Gate, Moran Admin Block, CSOC and DC/CCTV are 24-hour. Anyone on one of these on day D is off <b>every</b> post on day D+1, including when day D is in saved history. Forensic is a day duty: the same person may do Forensic on day D and Moran Gate or Moran Admin Block on day D+1. Nobody is put on two posts the same day. If a slot cannot be filled without breaking a rule, it is left empty and marked. Each day, posts are filled one person per department, rotating which department goes first. A department gets a second person only after every department with someone eligible has one. People with no department are Unassigned and go last. The summary lists who is represented each day.</p>
      <label><input type="checkbox" data-s="weekendIncludesFriday"${S.weekendIncludesFriday ? ' checked' : ''}> Weekend is Friday, Saturday and Sunday (untick for Saturday–Sunday only)</label>
      <label><input type="checkbox" data-s="avoidBackToBack"${S.avoidBackToBack ? ' checked' : ''}> Also avoid two days running after a day duty such as Forensic (does not override the 24-hour rest day)</label>
      <details><summary>Advanced weights</summary>
      ${[['wFair', 'Fairness (per duty already held)'], ['wBackToBack', 'Back-to-back penalty'], ['wWeekendCore', 'Last-weekend worker on Sat/Sun'], ['wWeekendFri', 'Last-weekend worker on Fri'], ['wComposition', 'Rank preference not met'], ['iterations', 'Search attempts']].map(([k, l]) => `<label>${l} <input type="number" data-s="${k}" value="${S[k] != null ? S[k] : G.DEFAULT_SETTINGS[k]}" style="width:80px"></label>`).join('')}
      </details>`;
  }
  $('#posts-list').addEventListener('change', (e) => {
    const card = e.target.closest('.post-card'); if (!card) return;
    const p = state.posts.find(x => x.id === card.dataset.id); const t = e.target;
    if (t.dataset.day != null) { const d = +t.dataset.day; p.days = (p.days || []).filter(x => x !== d); if (t.checked) p.days.push(d); }
    else if (t.dataset.f === 'slots') p.slots = Math.max(0, parseInt(t.value, 10) || 0);
    else if (t.dataset.f === 'allowBackToBack') p.allowBackToBack = t.checked;
    else if (t.dataset.f === 'twentyFourHour') p.twentyFourHour = t.checked;
    else if (t.dataset.f === 'composition') p.composition = t.value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
    else if (t.dataset.f === 'name') p.name = t.value.trim() || p.name;
    save();
  });
  $('#posts-list').addEventListener('click', (e) => {
    if (!e.target.dataset.del) return;
    const card = e.target.closest('.post-card'); const p = state.posts.find(x => x.id === card.dataset.id);
    if (!confirm(`Delete post ${p.name}?`)) return;
    state.posts = state.posts.filter(x => x !== p);
    state.personnel.forEach(x => { x.posts = (x.posts || []).filter(id => id !== p.id); });
    save(); renderPosts();
  });
  $('#btn-add-post').addEventListener('click', () => { state.posts.push({ id: uid('post'), name: 'New post', slots: 1, days: [0, 1, 2, 3, 4, 5, 6], allowBackToBack: false, composition: [] }); save(); renderPosts(); });
  $('#rules').addEventListener('change', (e) => {
    const k = e.target.dataset.s; if (!k) return;
    state.settings[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value);
    save();
  });
  $('#btn-export-json').addEventListener('click', async () => {
    const f = await api.saveFile({ content: JSON.stringify(state, null, 1), defaultName: 'duty-roster-backup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (f) toast('Backup saved');
  });
  $('#btn-import-json').addEventListener('click', async () => {
    const txt = await api.openFile({ filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!txt) return;
    try { state = normalise(JSON.parse(txt)); save(); renderAll(); toast('Backup restored'); } catch (e) { toast('That file is not a valid backup'); }
  });
  $('#btn-reset').addEventListener('click', () => {
    if (!confirm('Replace ALL data with the starting data? (Make a backup first if unsure.)')) return;
    state = normalise(null); save(); renderAll(); toast('Reset done');
  });

  function selectedRoster() {
    const list = state.savedRosters || [];
    return list.find(r => r.id === historySelection) || null;
  }
  function renderHistory() {
    const listEl = $('#history-list'); if (!listEl) return;
    const list = (state.savedRosters || []).slice().sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')) || String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    if (!historySelection || !list.some(r => r.id === historySelection)) historySelection = list.length ? list[0].id : null;
    const whenOf = (r) => r.savedAt ? String(r.savedAt).slice(0, 16).replace('T', ' ') : '';
    listEl.innerHTML = list.length ? list.map(r => `<button type="button" class="history-item${r.id === historySelection ? ' active' : ''}" data-id="${esc(r.id)}"><b>${esc(G.label(r.start))} – ${esc(G.label(r.end))}</b><span>${esc(r.source === 'import' ? ('Imported' + (whenOf(r) ? ' ' + whenOf(r) : '')) : (whenOf(r) || 'From earlier data'))}</span></button>`).join('') : '<p class="hint">No previous rosters yet. Generate a roster, click Save roster, or import a CSV.</p>';
    const roster = selectedRoster();
    const table = $('#history-table'), counts = $('#history-counts');
    if (!roster) { if (table) table.innerHTML = ''; if (counts) counts.innerHTML = ''; return; }
    if (table) table.innerHTML = readOnlyTable(roster.assignments || {}, roster.start, roster.end);
    if (counts) counts.innerHTML = '<h3>Duty count</h3>' + countsTable(tally(roster.assignments || {}, roster.start, roster.end));
  }
  const historyList = $('#history-list');
  if (historyList) historyList.addEventListener('click', (e) => {
    const btn = e.target.closest('.history-item'); if (!btn) return;
    historySelection = btn.dataset.id; renderHistory();
  });

  function renderAll() {
    const tab = document.querySelector('nav button.active').dataset.tab;
    if (tab === 'roster') renderRoster();
    else if (tab === 'history') renderHistory();
    else if (tab === 'status') renderStatus();
    else if (tab === 'personnel') renderPersonnel();
    else if (tab === 'weekend') renderWeekend();
    else if (tab === 'posts') renderPosts();
  }

  function showUpdateStatus(s) {
    s = s || {};
    const verEl = $('#app-version'), statusEl = $('#update-status'), checkBtn = $('#btn-check-updates'), installBtn = $('#btn-install-update');
    const current = s.current || (verEl && verEl.dataset.version) || '';
    if (verEl && current) verEl.textContent = 'v' + String(current).replace(/^v/i, '');
    const text = {
      idle: '',
      checking: 'Checking for updates…',
      'up-to-date': 'Up to date',
      available: 'Update available ' + (s.latest || ''),
      downloading: 'Downloading ' + (s.percent != null ? s.percent + '%' : '…'),
      ready: 'Ready — restart to install',
      error: s.message || 'could not check for updates'
    }[s.state];
    if (statusEl && text != null) statusEl.textContent = text;
    const lastEl = $('#update-last');
    if (lastEl) {
      if (s.lastUpdate && s.lastUpdate.at) lastEl.textContent = 'Last update: ' + (s.lastUpdate.ok ? 'success' : 'failed') + ' (see log)';
      else lastEl.textContent = '';
    }
    if (checkBtn) checkBtn.disabled = s.state === 'checking' || s.state === 'downloading';
    if (installBtn) installBtn.hidden = s.state !== 'ready';
  }
  const checkBtn = $('#btn-check-updates');
  if (checkBtn) checkBtn.addEventListener('click', () => {
    if (!api.checkForUpdates) return showUpdateStatus({ state: 'error', message: 'could not check for updates' });
    api.checkForUpdates().then(showUpdateStatus).catch(() => showUpdateStatus({ state: 'error', message: 'could not check for updates' }));
  });
  const installBtn = $('#btn-install-update');
  if (installBtn) installBtn.addEventListener('click', () => {
    if (!api.installUpdate) return;
    api.installUpdate().then(r => { if (r && r.message && !r.ok) toast(r.message); });
  });
  if (api.onUpdateStatus) api.onUpdateStatus(showUpdateStatus);
  if (api.getVersion) api.getVersion().then(v => { const verEl = $('#app-version'); if (verEl && v) verEl.textContent = 'v' + String(v).replace(/^v/i, ''); }).catch(() => {});
  if (api.getUpdateStatus) api.getUpdateStatus().then(s => { if (s) showUpdateStatus(s); }).catch(() => {});

  // headless smoke-test hook (used by ROSTER_SMOKE_TEST)
  window.__smoke = () => {
    const res = G.generate(input());
    return { people: state.personnel.length, posts: state.posts.length, tableRows: document.querySelectorAll('#roster-table tbody tr').length,
      errors: res.warnings.filter(w => w.level === 'error').length, warnings: res.warnings.filter(w => w.level === 'warn').length,
      unfilled: res.warnings.filter(w => w.type === 'unfilled').length };
  };

  api.load().then(d => {
    state = normalise(d);
    if (!d) {
      const res = G.generate(input());
      state.current.assignments = res.assignments;
      rememberRoster({ start: state.current.start, end: state.current.end, assignments: res.assignments });
      save();
    }
    api.dataPath().then(p => { $('#data-path').textContent = p; });
    renderAll();
  });
})();
