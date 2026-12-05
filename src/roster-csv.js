/* Import and export a worked roster as CSV.
   Header is exactly: date,post,service_no,rank,name
   Shared by the app and the node tests. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterCsv = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HEADER = ['date', 'post', 'service_no', 'rank', 'name'];
  const ALIASES = {
    'moran gate': 'gate',
    'gate': 'gate',
    'moran admin block': 'admin',
    'admin block': 'admin',
    'moran admin': 'admin',
    'admin': 'admin',
    'csoc': 'csoc',
    'dc/cctv': 'dc',
    'dc': 'dc',
    'cctv': 'dc',
    'forensic': 'forensic'
  };
  const ALWAYS_24H = { gate: true, admin: true, csoc: true, dc: true };

  function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function dow(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function norm(s) { return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase(); }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function dayHasDuty(day) {
    return !!day && typeof day === 'object' && Object.keys(day).some(k => (day[k] || []).some(Boolean));
  }
  function dutyDates(map) {
    return Object.keys(map || {}).filter(d => dayHasDuty(map[d])).sort();
  }

  function parseRecords(text) {
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const records = [];
    let cells = [];
    let cur = '';
    let quoted = false;
    let line = 1;
    let startLine = 1;
    function pushCell() { cells.push(cur); cur = ''; }
    function pushRecord() {
      if (cells.some(c => String(c).trim() !== '')) records.push({ line: startLine, cells: cells });
      cells = [];
      startLine = line;
    }
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"') {
          if (src[i + 1] === '"') { cur += '"'; i++; }
          else quoted = false;
        } else {
          cur += c;
          if (c === '\n') line++;
        }
        continue;
      }
      if (c === '"') quoted = true;
      else if (c === ',') pushCell();
      else if (c === '\n') { pushCell(); pushRecord(); line++; startLine = line; }
      else if (c !== '\r') cur += c;
    }
    pushCell();
    if (cells.some(c => String(c).trim() !== '')) records.push({ line: startLine, cells: cells });
    return records;
  }

  function resolvePost(raw, posts) {
    const key = norm(raw);
    if (!key) return null;
    const id = ALIASES[key];
    if (id) {
      const byId = (posts || []).find(p => p.id === id);
      if (byId) return byId;
    }
    const byName = (posts || []).find(p => norm(p.name) === key || norm(p.id) === key);
    return byName || null;
  }

  function canonicalRank(raw, ranks) {
    const trimmed = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
    const hit = (ranks || []).find(r => r.toLowerCase() === trimmed.toLowerCase());
    return { rank: hit || trimmed, known: !trimmed || !!hit };
  }

  function is24h(post) {
    if (!post || post.id === 'forensic') return false;
    if (ALWAYS_24H[post.id]) return true;
    return post.twentyFourHour === true;
  }
  function postActive(post, iso) {
    return !post.days || post.days.indexOf(dow(iso)) >= 0;
  }
  function statusOn(pid, iso, statuses) {
    for (const s of statuses || []) {
      if (s.personId === pid && s.type && s.type !== 'Available' && s.from <= iso && iso <= (s.to || s.from)) return s.type;
    }
    return null;
  }
  function who(p) {
    if (!p) return 'Unknown person';
    return [p.svc, p.rank, p.name].filter(Boolean).join(' ') || p.id;
  }
  function weekendStart(iso, includeFriday) {
    const w = dow(iso);
    if (w === 5) return includeFriday ? iso : null;
    if (w === 6) return addDays(iso, -1);
    if (w === 0) return addDays(iso, -2);
    return null;
  }
  function weekendDays(fri, includeFriday) {
    return includeFriday ? [fri, addDays(fri, 1), addDays(fri, 2)] : [addDays(fri, 1), addDays(fri, 2)];
  }

  function matchPerson(row, personnel) {
    const svc = norm(row.serviceNo);
    if (svc) {
      const bySvc = personnel.filter(p => norm(p.svc) === svc);
      if (bySvc.length) return bySvc[0];
    }
    const byName = personnel.filter(p => norm(p.rank) === norm(row.rank) && norm(p.name) === norm(row.name));
    if (!byName.length) return null;
    if (!svc) return byName[0];
    const compatible = byName.filter(p => !norm(p.svc) || norm(p.svc) === svc);
    return compatible[0] || null;
  }

  function unknownKey(row) {
    const svc = norm(row.serviceNo);
    if (svc) return 'svc:' + svc;
    return 'name:' + norm(row.rank) + '|' + norm(row.name);
  }

  function prepareImport(text, data, opts) {
    opts = opts || {};
    data = data || {};
    const posts = data.posts || [];
    const personnel = data.personnel || [];
    const records = parseRecords(text);
    if (!records.length) return { ok: false, errors: ['The file is empty. The first line must be date,post,service_no,rank,name'] };
    const head = records[0].cells.map(c => String(c).trim());
    if (head.length !== HEADER.length || head.some((c, i) => c !== HEADER[i])) {
      return { ok: false, errors: ['Header must be exactly date,post,service_no,rank,name'] };
    }

    const errors = [];
    const warnings = [];
    const parsed = [];
    records.slice(1).forEach(rec => {
      const cells = rec.cells.map(c => String(c == null ? '' : c).trim());
      if (cells.length < 5) {
        errors.push({ line: rec.line, msg: 'Line ' + rec.line + ' needs five columns: date, post, service_no, rank, name' });
        return;
      }
      const date = cells[0];
      const post = resolvePost(cells[1], posts);
      const serviceNo = cells[2];
      const ranked = canonicalRank(cells[3], opts.ranks);
      const name = cells[4].replace(/\s+/g, ' ');
      if (!validDate(date)) {
        errors.push({ line: rec.line, msg: 'Line ' + rec.line + ': "' + date + '" is not a date in YYYY-MM-DD form' });
        return;
      }
      if (!post) {
        errors.push({ line: rec.line, msg: 'Line ' + rec.line + ': "' + cells[1] + '" is not a post. Use Moran Gate, Moran Admin Block, CSOC, DC/CCTV or Forensic (Gate, Admin and DC are also accepted)' });
        return;
      }
      if (!name) {
        errors.push({ line: rec.line, msg: 'Line ' + rec.line + ' has no name' });
        return;
      }
      if (!ranked.known) warnings.push({ level: 'warn', type: 'rank', date: date, msg: 'Line ' + rec.line + ': rank "' + ranked.rank + '" is not a usual rank. It will be stored as typed.' });
      parsed.push({ line: rec.line, date: date, post: post, serviceNo: serviceNo, rank: ranked.rank, name: name });
    });
    if (!parsed.length) {
      return { ok: false, errors: errors.length ? errors.map(e => e.msg) : ['The file has no duty rows under the header'] };
    }

    const unknownByKey = {};
    const unknown = [];
    const assignments = {};
    const seen = {};
    parsed.forEach(row => {
      const hit = matchPerson(row, personnel);
      let pid;
      let record;
      if (hit) {
        pid = hit.id;
        record = hit;
      } else {
        const key = unknownKey(row);
        if (!unknownByKey[key]) {
          const created = { id: 'pending:' + key, svc: row.serviceNo, rank: row.rank, name: row.name, posts: [], pending: true };
          unknownByKey[key] = created;
          unknown.push(created);
        }
        const u = unknownByKey[key];
        if (norm(u.name) !== norm(row.name) || norm(u.rank) !== norm(row.rank)) {
          warnings.push({ level: 'warn', type: 'identity', date: row.date, msg: 'Service number ' + (row.serviceNo || '(blank)') + ' is also listed as ' + row.rank + ' ' + row.name + '. The first spelling (' + u.rank + ' ' + u.name + ') is used.' });
        }
        if (row.post && u.posts.indexOf(row.post.id) < 0) u.posts.push(row.post.id);
        pid = u.id;
        record = u;
      }
      const day = assignments[row.date] || (assignments[row.date] = {});
      const arr = day[row.post.id] || (day[row.post.id] = []);
      const slotKey = row.date + '|' + row.post.id + '|' + pid;
      if (seen[slotKey]) {
        warnings.push({ level: 'warn', type: 'duplicate-row', date: row.date, personId: pid, postId: row.post.id, msg: who(record) + ' is listed more than once on ' + row.post.name + ' on ' + row.date + '. The extra row is skipped.' });
        return;
      }
      seen[slotKey] = true;
      arr.push(pid);
    });

    const byId = {};
    personnel.forEach(p => { byId[p.id] = p; });
    unknown.forEach(p => { byId[p.id] = p; });
    const postById = {};
    posts.forEach(p => { postById[p.id] = p; });
    const dates = dutyDates(assignments);
    const dateSet = {};
    dates.forEach(d => { dateSet[d] = true; });

    function dutiesOn(pid, iso) {
      const source = dateSet[iso] ? (assignments[iso] || {}) : ((data.history || {})[iso] || {});
      const found = [];
      Object.keys(source).forEach(postId => {
        (source[postId] || []).forEach(x => { if (x === pid) found.push(postById[postId] || { id: postId, name: postId }); });
      });
      return found;
    }

    dates.forEach(d => {
      const day = assignments[d];
      const seenToday = {};
      Object.keys(day).forEach(postId => {
        const post = postById[postId] || { id: postId, name: postId, slots: (day[postId] || []).length };
        const people = day[postId] || [];
        if (post.slots > 0 && people.length > post.slots) {
          warnings.push({ level: 'warn', type: 'slots', date: d, postId: postId, msg: d + ': ' + post.name + ' has ' + people.length + ' people in the file and ' + post.slots + ' slots. All of them are kept so the extra names still count.' });
        }
        people.forEach(pid => {
          const p = byId[pid];
          const label = who(p);
          if (seenToday[pid]) {
            warnings.push({ level: 'warn', type: 'double', date: d, personId: pid, postId: postId, msg: label + ' is on ' + seenToday[pid] + ' and ' + post.name + ' on ' + d + '.' });
          }
          seenToday[pid] = post.name;
          if (!postActive(post, d)) {
            warnings.push({ level: 'warn', type: 'inactive', date: d, personId: pid, postId: postId, msg: label + ' is on ' + post.name + ' on ' + d + ', which has no duty that day.' });
          }
          if (p && !p.pending && (p.posts || []).indexOf(post.id) < 0) {
            warnings.push({ level: 'warn', type: 'ineligible', date: d, personId: pid, postId: postId, msg: label + ' is not in the ' + post.name + ' pool, but is listed on it on ' + d + '.' });
          }
          const away = p && !p.pending ? statusOn(pid, d, data.statuses) : null;
          if (away) warnings.push({ level: 'warn', type: 'unavailable', date: d, personId: pid, postId: postId, msg: label + ' is on ' + away + ' on ' + d + '.' });
          const prev = addDays(d, -1);
          const prevPosts = dutiesOn(pid, prev).filter(is24h);
          if (prevPosts.length) {
            warnings.push({ level: 'warn', type: 'rest24', date: d, personId: pid, postId: postId, msg: label + ' did a 24-hour duty (' + prevPosts.map(x => x.name).join(' and ') + ') on ' + prev + ' and is also on ' + post.name + ' on ' + d + '.' });
          }
          if (is24h(post)) {
            const next = addDays(d, 1);
            const nextPosts = dutiesOn(pid, next);
            if (nextPosts.length && !dateSet[next]) {
              warnings.push({ level: 'warn', type: 'rest24', date: d, personId: pid, postId: postId, msg: label + ' is on 24-hour duty (' + post.name + ') on ' + d + ' and is also on ' + nextPosts.map(x => x.name).join(' and ') + ' on ' + next + '.' });
            }
          }
        });
      });
    });

    const existing = {};
    dutyDates(data.history).forEach(d => { existing[d] = true; });
    (data.savedRosters || []).forEach(r => dutyDates(r.assignments).forEach(d => { existing[d] = true; }));
    const overlapDates = dates.filter(d => existing[d]);

    return {
      ok: true,
      start: dates[0],
      end: dates[dates.length - 1],
      dates: dates,
      assignments: assignments,
      unknown: unknown,
      warnings: warnings,
      errors: errors.map(e => e.msg),
      overlapDates: overlapDates,
      rowCount: parsed.length
    };
  }

  function remapAssignments(assignments, mapId) {
    const out = {};
    Object.keys(assignments || {}).sort().forEach(d => {
      const day = {};
      Object.keys(assignments[d] || {}).forEach(postId => {
        const ids = (assignments[d][postId] || []).map(mapId).filter(Boolean);
        if (ids.length) day[postId] = ids;
      });
      if (dayHasDuty(day)) out[d] = day;
    });
    return out;
  }

  function chunkAssignments(assignments, meta) {
    const dates = dutyDates(assignments);
    const groups = [];
    dates.forEach(d => {
      const last = groups[groups.length - 1];
      if (last && addDays(last.end, 1) === d) { last.end = d; last.dates.push(d); }
      else groups.push({ start: d, end: d, dates: [d] });
    });
    return groups.map((g, i) => {
      const roster = {
        id: i === 0 ? meta.id : (meta.id + '-' + g.start),
        start: g.start,
        end: g.end,
        savedAt: meta.savedAt || null,
        assignments: {}
      };
      if (meta.source) roster.source = meta.source;
      g.dates.forEach(d => { roster.assignments[d] = clone(assignments[d]); });
      return roster;
    });
  }

  function peopleOnDays(history, days) {
    const ids = [];
    const seen = {};
    days.forEach(d => {
      const day = (history || {})[d] || {};
      Object.keys(day).forEach(postId => (day[postId] || []).forEach(pid => {
        if (pid && !seen[pid]) { seen[pid] = true; ids.push(pid); }
      }));
    });
    return ids;
  }

  function latestWeekendFri(dates, includeFriday) {
    let best = null;
    (dates || []).forEach(d => {
      const fri = weekendStart(d, includeFriday);
      if (!fri) return;
      const days = weekendDays(fri, includeFriday);
      if (!days.some(x => dates.indexOf(x) >= 0)) return;
      if (!best || fri > best) best = fri;
    });
    return best;
  }

  function lastDutyDate(data) {
    let last = '';
    dutyDates(data && data.history).forEach(d => { if (d > last) last = d; });
    (data && data.savedRosters || []).forEach(r => {
      if (r && r.end && r.end > last) last = r.end;
      dutyDates(r && r.assignments).forEach(d => { if (d > last) last = d; });
    });
    return last;
  }

  function nextStart(data) {
    const last = lastDutyDate(data);
    return last ? addDays(last, 1) : '';
  }

  function commitImport(data, prepared, opts) {
    opts = opts || {};
    if (!prepared || !prepared.ok) return { ok: false, message: 'Nothing to import' };
    if (!data.history || typeof data.history !== 'object' || Array.isArray(data.history)) data.history = {};
    if (!Array.isArray(data.savedRosters)) data.savedRosters = [];
    if (!Array.isArray(data.personnel)) data.personnel = [];
    const addUnknown = opts.addUnknown !== false;
    const idFactory = opts.idFactory || function (u) { return 'p-' + norm(u.svc || u.name).replace(/[^a-z0-9]+/g, '').slice(0, 24) + '-' + Math.random().toString(36).slice(2, 6); };
    const idMap = {};
    const added = [];
    if (addUnknown) {
      (prepared.unknown || []).forEach(u => {
        const id = idFactory(u);
        idMap[u.id] = id;
        const person = { id: id, svc: u.svc || '', rank: u.rank || '', name: u.name, department: '', posts: (u.posts || []).slice(), active: true };
        data.personnel.push(person);
        added.push(person);
      });
    }
    const assignments = remapAssignments(prepared.assignments, function (pid) {
      if (String(pid).indexOf('pending:') === 0) return addUnknown ? (idMap[pid] || null) : null;
      return pid;
    });
    const dates = dutyDates(assignments);
    if (!dates.length) return { ok: false, message: 'No matched people to import. Tick add people, or match service numbers and names to personnel.' };

    const dateSet = {};
    dates.forEach(d => { dateSet[d] = true; });
    const overlapDates = dates.filter(d => dayHasDuty((data.history || {})[d]) || (data.savedRosters || []).some(r => dayHasDuty((r.assignments || {})[d])));
    const kept = [];
    data.savedRosters.forEach(r => {
      const remain = {};
      Object.keys(r.assignments || {}).forEach(d => { if (!dateSet[d]) remain[d] = r.assignments[d]; });
      chunkAssignments(remain, r).forEach(part => kept.push(part));
    });
    data.savedRosters = kept;
    dates.forEach(d => { data.history[d] = clone(assignments[d]); });

    const roster = {
      id: opts.rosterId || ('import-' + dates[0] + '_' + dates[dates.length - 1] + '-' + Math.random().toString(36).slice(2, 6)),
      start: dates[0],
      end: dates[dates.length - 1],
      savedAt: opts.savedAt || new Date().toISOString(),
      source: 'import',
      assignments: clone(assignments)
    };
    data.savedRosters.push(roster);

    const includeFriday = !data.settings || data.settings.weekendIncludesFriday !== false;
    const fri = latestWeekendFri(dates, includeFriday);
    if (fri) data.lastWeekend = { fri: fri, ids: peopleOnDays(data.history, weekendDays(fri, includeFriday)), edited: false };

    return { ok: true, roster: roster, added: added, overlapDates: overlapDates, nextStart: nextStart(data), weekend: data.lastWeekend || null };
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCsv(assignments, personnel, posts) {
    const byId = {};
    (personnel || []).forEach(p => { byId[p.id] = p; });
    const lines = [HEADER.join(',')];
    const postOrder = posts || [];
    dutyDates(assignments).forEach(d => {
      const day = assignments[d] || {};
      const used = {};
      postOrder.forEach(post => {
        used[post.id] = true;
        (day[post.id] || []).forEach(pid => {
          if (!pid) return;
          const p = byId[pid] || {};
          lines.push([d, post.name || post.id, p.svc || '', p.rank || '', p.name || ''].map(csvCell).join(','));
        });
      });
      Object.keys(day).forEach(postId => {
        if (used[postId]) return;
        (day[postId] || []).forEach(pid => {
          if (!pid) return;
          const p = byId[pid] || {};
          lines.push([d, postId, p.svc || '', p.rank || '', p.name || ''].map(csvCell).join(','));
        });
      });
    });
    return lines.join('\r\n') + '\r\n';
  }

  return { HEADER: HEADER, prepareImport: prepareImport, commitImport: commitImport, toCsv: toCsv, nextStart: nextStart, lastDutyDate: lastDutyDate, parseRecords: parseRecords };
});
