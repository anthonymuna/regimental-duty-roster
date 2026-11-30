/* Regimental Duty Roster - renderer (vanilla JS) */
(function () {
  'use strict';
  const G = window.RosterGen;
  const api = window.api || { // browser fallback (localStorage) so the page also works outside Electron
    load: async () => { try { return JSON.parse(localStorage.getItem('roster-data')); } catch (e) { return null; } },
    save: async (d) => localStorage.setItem('roster-data', JSON.stringify(d)),
    dataPath: async () => 'browser localStorage',
    saveFile: async ({ content, defaultName }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content])); a.download = defaultName; a.click(); return defaultName; },
    openFile: async () => null
  };
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const DAYS = G.DAY_NAMES;
  let state = null;
  let lastResult = null;

  // ---------- persistence ----------
  let saveTimer = null;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => api.save(state), 250); }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }

  function normalise(d) {
    const seed = RosterSeed.create();
    d = d || seed;
    ['personnel', 'posts', 'statuses'].forEach(k => { if (!Array.isArray(d[k])) d[k] = seed[k]; });
    d.history = d.history || {};
    d.posts.forEach(p => {
      if (p.id === 'forensic') p.twentyFourHour = false;
      else if (G.TWENTY_FOUR_HOUR_POSTS[p.id]) p.twentyFourHour = true;
      else if (typeof p.twentyFourHour !== 'boolean') p.twentyFourHour = false;
    });
    d.lastWeekend = d.lastWeekend || { fri: null, ids: [] };
    d.settings = Object.assign({ weekendIncludesFriday: true, avoidBackToBack: true }, d.settings || {});
    d.current = Object.assign({ start: seed.current.start, end: seed.current.end, seed: 1, assignments: {}, pins: {} }, d.current || {});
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
    const btn = $('#btn-generate'); btn.disabled = true; btn.textContent = 'Working…';
    setTimeout(() => {
      try {
        const res = G.generate(input());
        state.current.assignments = res.assignments;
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
    const A = ensureGrid();
    Object.keys(A).forEach(d => { state.history[d] = JSON.parse(JSON.stringify(A[d])); });
    save(); toast('Saved ' + Object.keys(A).length + ' days to history');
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
    let h = '<tr><th>Service No</th><th>Rank</th><th>Name</th><th>Active</th>' + posts.map(p => `<th>${esc(p.name)}</th>`).join('') + '<th></th></tr>';
    sortedPeople(state.personnel).forEach(p => {
      h += `<tr data-id="${esc(p.id)}"><td><input type="text" data-f="svc" value="${esc(p.svc || '')}" style="width:90px"></td>` +
        `<td><select data-f="rank">${G.RANKS.map(r => `<option${r === p.rank ? ' selected' : ''}>${r}</option>`).join('')}</select></td>` +
        `<td><input type="text" data-f="name" value="${esc(p.name)}"></td>` +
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
  function renderWeekend() {
    const pf = prevFri();
    if (!pf) { $('#wk-label').textContent = 'The roster period has no weekend.'; $('#wk-list').innerHTML = ''; return; }
    const days = G.weekendDays(pf, Object.assign({}, G.DEFAULT_SETTINGS, state.settings));
    const lw = state.lastWeekend;
    const applies = !lw.fri || lw.fri === pf;
    $('#wk-label').innerHTML = `Previous weekend for the roster starting ${esc(G.label(state.current.start))}: <b>${esc(days.map(G.label).join(', '))}</b>` + (applies ? '' : `<br><span style="color:#a3261c">Ticks below were saved for the weekend of ${esc(G.label(lw.fri))}; they don't apply to this period until you tick again.</span>`);
    const ids = applies ? lw.ids : [];
    $('#wk-list').innerHTML = sortedPeople(state.personnel.filter(p => p.active !== false || ids.includes(p.id))).map(p => `<label><input type="checkbox" value="${esc(p.id)}"${ids.includes(p.id) ? ' checked' : ''}> ${esc(G.displayName(p))}</label>`).join('');
  }
  $('#wk-list').addEventListener('change', () => {
    state.lastWeekend = { fri: prevFri(), ids: [...document.querySelectorAll('#wk-list input:checked')].map(i => i.value) };
    save(); renderWeekend();
  });
  $('#btn-wk-derive').addEventListener('click', () => {
    const pf = prevFri(); if (!pf) return;
    const ids = new Set(state.lastWeekend.fri === pf ? state.lastWeekend.ids : []);
    let n = 0;
    G.weekendDays(pf, Object.assign({}, G.DEFAULT_SETTINGS, state.settings)).forEach(d => Object.values(state.history[d] || {}).forEach(arr => arr.forEach(id => { if (id && !ids.has(id)) { ids.add(id); n++; } })));
    state.lastWeekend = { fri: pf, ids: [...ids] }; save(); renderWeekend();
    toast(n ? `Added ${n} from saved history` : 'Nothing found in saved history for that weekend');
  });
  $('#btn-wk-clear').addEventListener('click', () => { state.lastWeekend = { fri: prevFri(), ids: [] }; save(); renderWeekend(); });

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
      <p class="rule-note"><b>24-hour duties (hard rule).</b> Moran Gate, Moran Admin Block, CSOC and DC/CCTV are 24-hour. Anyone on one of these on day D is off <b>every</b> post on day D+1, including when day D is in saved history. Forensic is a day duty: the same person may do Forensic on day D and Moran Gate or Moran Admin Block on day D+1. Nobody is put on two posts the same day. If a slot cannot be filled without breaking a rule, it is left empty and marked.</p>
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

  function renderAll() {
    const tab = document.querySelector('nav button.active').dataset.tab;
    if (tab === 'roster') renderRoster();
    else if (tab === 'status') renderStatus();
    else if (tab === 'personnel') renderPersonnel();
    else if (tab === 'weekend') renderWeekend();
    else if (tab === 'posts') renderPosts();
  }

  // headless smoke-test hook (used by ROSTER_SMOKE_TEST)
  window.__smoke = () => {
    const res = G.generate(input());
    return { people: state.personnel.length, posts: state.posts.length, tableRows: document.querySelectorAll('#roster-table tbody tr').length,
      errors: res.warnings.filter(w => w.level === 'error').length, warnings: res.warnings.filter(w => w.level === 'warn').length,
      unfilled: res.warnings.filter(w => w.type === 'unfilled').length };
  };

  api.load().then(d => {
    state = normalise(d);
    if (!d) { state.current.assignments = G.generate(input()).assignments; save(); }
    api.dataPath().then(p => { $('#data-path').textContent = p; });
    renderAll();
  });
})();
