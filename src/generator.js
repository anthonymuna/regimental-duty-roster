/* Duty roster generator - shared by the app (browser) and node tests. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterGen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_MS = 86400000;
  const RANKS = ['Pte', 'Spte', 'L/Cpl', 'Cpl', 'Sgt', 'SSgt', 'WO2', 'WO1', 'Lt', 'Capt'];
  const RANK_GROUP = { 'Pte': 'pte', 'Spte': 'pte', 'L/Cpl': 'cpl', 'Cpl': 'cpl', 'Sgt': 'sgt', 'SSgt': 'sgt', 'WO2': 'sgt', 'WO1': 'sgt', 'Lt': 'offr', 'Capt': 'offr' };
  const GROUP_LABEL = { sgt: 'Sergeant-level', cpl: 'Corporal-level', pte: 'Private-level', offr: 'Officer' };
  const STATUS_TYPES = ['Leave', 'Pass', 'Sick Off', 'Off'];
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const DEFAULT_SETTINGS = {
    weekendIncludesFriday: true, // weekend = Fri, Sat, Sun
    avoidBackToBack: true,
    iterations: 150,
    polishTop: 3,
    polishPasses: 4,
    noise: 40,
    wFair: 100,          // per duty already held in the period
    wPostRepeat: 15,     // per duty already held on the same post
    wBackToBack: 1000,
    wWeekendCore: 1600,  // worked last weekend and on duty Sat/Sun
    wWeekendFri: 450,    // worked last weekend and on duty Fri
    wSecondWeekendDay: 250,
    wComposition: 300,   // rank-group preference for a slot not met
    wUnfilled: 5000,
    wDepartment: 8000,   // a department got a second person while another eligible department had none
    wHard: 20000,
    wSpread: 60,         // final scoring: squared deviation from the shared duty total
    historyWindowDays: 14 // earlier duties counted when balancing (previous fortnight)
  };

  // ---------- date helpers (ISO yyyy-mm-dd, UTC based) ----------
  function parse(iso) { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function fmt(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(iso, n) { return fmt(parse(iso) + n * DAY_MS); }
  function dow(iso) { return new Date(parse(iso)).getUTCDay(); }
  function dateRange(a, b) { const out = []; if (!a || !b) return out; for (let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d); return out; }
  function label(iso) { const [y, m, d] = iso.split('-'); return DAY_NAMES[dow(iso)] + ' ' + d + '/' + m + '/' + y.slice(2); }
  function rankGroup(rank) { return RANK_GROUP[rank] || 'sgt'; }

  function weekendStart(iso, S) { // returns the Friday (or Saturday if Fri not part of weekend) of the weekend containing iso, else null
    const w = dow(iso);
    if (w === 5) return S.weekendIncludesFriday ? iso : null;
    if (w === 6) return addDays(iso, -1);
    if (w === 0) return addDays(iso, -2);
    return null;
  }
  function weekendDays(fri, S) { return S.weekendIncludesFriday ? [fri, addDays(fri, 1), addDays(fri, 2)] : [addDays(fri, 1), addDays(fri, 2)]; }
  function isCore(iso) { const w = dow(iso); return w === 6 || w === 0; }

  function postActiveOn(post, iso) { return !post.days || post.days.indexOf(dow(iso)) >= 0; }

  function statusOn(pid, iso, statuses) {
    for (const s of statuses || []) {
      if (s.personId === pid && s.type && s.type !== 'Available' && s.from <= iso && iso <= (s.to || s.from)) return s.type;
    }
    return null;
  }

  function displayName(p) { if (!p) return ''; return (p.svc ? p.svc + ' ' : '') + p.rank + ' ' + p.name; }

  // ---------- RNG ----------
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // ---------- context ----------
  function makeContext(input) {
    const S = Object.assign({}, DEFAULT_SETTINGS, input.settings || {});
    const dates = dateRange(input.startDate, input.endDate);
    const postById = {};
    (input.posts || []).forEach(p => { postById[p.id] = p; });
    const posts = (input.posts || []).filter(p => p.slots > 0);
    const personnel = input.personnel || [];
    const byId = {}; personnel.forEach(p => { byId[p.id] = p; });
    const people = personnel.filter(p => p.active !== false);
    const statuses = input.statuses || [];
    // history: { date: { postId: [personId,...] } } -> histDay[date][personId] = postId
    // Two posts the same day are joined with "|", so a 24-hour post is not hidden by the other one.
    const histDay = {};
    const history = input.history || {};
    Object.keys(history).forEach(d => {
      histDay[d] = {};
      Object.keys(history[d] || {}).forEach(postId => {
        (history[d][postId] || []).forEach(personId => {
          if (!personId) return;
          histDay[d][personId] = histDay[d][personId] ? histDay[d][personId] + '|' + postId : postId;
        });
      });
    });
    let firstFri = null;
    for (const d of dates) { const f = weekendStart(d, S); if (f) { firstFri = f; break; } }
    const lw = input.lastWeekend || {};
    let manualPrev = [];
    if (firstFri && lw.ids && (!lw.fri || lw.fri === addDays(firstFri, -7))) manualPrev = lw.ids.slice();
    const avail = {}; // date -> pid -> status|null
    dates.forEach(d => { avail[d] = {}; personnel.forEach(p => { avail[d][p.id] = statusOn(p.id, d, statuses); }); });
    const priorCount = {};
    const priorPost = {};
    personnel.forEach(p => { priorCount[p.id] = 0; priorPost[p.id] = {}; });
    if (dates.length && S.historyWindowDays > 0) {
      const from = addDays(dates[0], -S.historyWindowDays);
      const until = addDays(dates[0], -1);
      Object.keys(histDay).forEach(d => {
        if (d < from || d > until) return;
        Object.keys(histDay[d]).forEach(pid => {
          if (priorCount[pid] == null) return;
          String(histDay[d][pid]).split('|').filter(Boolean).forEach(postId => {
            priorCount[pid]++;
            priorPost[pid][postId] = (priorPost[pid][postId] || 0) + 1;
          });
        });
      });
    }
    return { S, dates, dateSet: new Set(dates), posts, postById, personnel, people, byId, statuses, histDay, firstFri, manualPrev, avail, pins: input.pins || {}, priorCount, priorPost };
  }

  function makeLookup(ctx, A) {
    // dayOf[date][pid] = postId for in-period dates from A
    const dayOf = {};
    ctx.dates.forEach(d => { dayOf[d] = {}; const day = A[d] || {}; Object.keys(day).forEach(pid => (day[pid] || []).forEach(x => { if (x) dayOf[d][x] = dayOf[d][x] ? dayOf[d][x] + '|' + pid : pid; })); });
    function dutyOn(pid, d) { if (ctx.dateSet.has(d)) return dayOf[d][pid] || null; return (ctx.histDay[d] && ctx.histDay[d][pid]) || null; }
    function prevWeekendWorkers(fri) {
      const prevFri = addDays(fri, -7); const set = new Set();
      weekendDays(prevFri, ctx.S).forEach(d => { ctx.personnel.forEach(p => { if (dutyOn(p.id, d)) set.add(p.id); }); });
      if (fri === ctx.firstFri) ctx.manualPrev.forEach(id => set.add(id));
      return set;
    }
    return { dayOf, dutyOn, prevWeekendWorkers };
  }

  function emptyAssignments(ctx) {
    const A = {};
    ctx.dates.forEach(d => { A[d] = {}; ctx.posts.forEach(post => { if (postActiveOn(post, d)) A[d][post.id] = new Array(post.slots).fill(null); }); });
    return A;
  }

  // Gate, Admin, CSOC and DC/CCTV are always 24-hour, even if saved data says otherwise.
  // Forensic is always a day duty. Any other post is 24-hour only when flagged.
  const TWENTY_FOUR_HOUR_POSTS = { gate: true, admin: true, csoc: true, dc: true };

  function postIs24h(post) {
    if (!post) return false;
    if (post.id === 'forensic') return false;
    if (TWENTY_FOUR_HOUR_POSTS[post.id]) return true;
    return post.twentyFourHour === true;
  }

  function dutyIs24h(ctx, postRef) {
    if (!postRef) return false;
    return String(postRef).split('|').some(id => {
      const post = ctx.postById && ctx.postById[id];
      if (post) return postIs24h(post);
      if (id === 'forensic') return false;
      return !!TWENTY_FOUR_HOUR_POSTS[id];
    });
  }

  // True when pid cannot take `post` on date d. A 24-hour duty on D blocks every post on D+1.
  // Forensic does not: Forensic on D may be followed by Gate or Admin (or any other post) on D+1.
  function restConflict(ctx, dutyOn, pid, d, post) {
    if (dutyIs24h(ctx, dutyOn(pid, addDays(d, -1)))) return true;
    if (post && postIs24h(post) && dutyOn(pid, addDays(d, 1))) return true;
    return false;
  }

  function dutyOnAssignment(ctx, A, pid, d) {
    if (ctx.dateSet.has(d)) {
      const day = (A && A[d]) || {};
      const hits = [];
      Object.keys(day).forEach(postId => (day[postId] || []).forEach(x => { if (x === pid) hits.push(postId); }));
      return hits.length ? hits.join('|') : null;
    }
    return (ctx.histDay[d] && ctx.histDay[d][pid]) || null;
  }

  function unfilledReason(ctx, dutyOn, d, post, assigned) {
    const pool = ctx.people.filter(p => (p.posts || []).includes(post.id));
    if (!pool.length) return 'nobody in this post\'s pool is active';
    let rest = 0, busy = 0, away = 0, free = 0;
    pool.forEach(p => {
      if (assigned.has(p.id)) { busy++; return; }
      if (ctx.avail[d][p.id]) { away++; return; }
      if (restConflict(ctx, dutyOn, p.id, d, post)) { rest++; return; }
      free++;
    });
    if (free > 0) return 'no name was chosen';
    const parts = [];
    if (rest) parts.push(rest + ' blocked by the 24-hour rest rule');
    if (busy) parts.push(busy + ' already on another post today');
    if (away) parts.push(away + ' on leave, pass, sick off or off');
    if (!parts.length) parts.push('no eligible person');
    return 'cannot fill without breaking a rule (' + parts.join('; ') + ')';
  }

  function b2bConflict(ctx, post, otherPostId) {
    // Soft preference only. A 24-hour rest day is a hard rule and is never waived here.
    if (!otherPostId) return false;
    if (!ctx.S.avoidBackToBack) return false;
    if (post && post.allowBackToBack && otherPostId === post.id && !postIs24h(post)) return false;
    return true;
  }

  // ---------- one greedy pass ----------
  function buildOnce(ctx, rng, noise) {
    const S = ctx.S;
    const A = emptyAssignments(ctx);
    const count = {}, postCount = {}, wkCount = {};
    ctx.personnel.forEach(p => { count[p.id] = 0; postCount[p.id] = {}; wkCount[p.id] = {}; });
    const dayOf = {}; ctx.dates.forEach(d => { dayOf[d] = {}; });
    const postById = {}; ctx.posts.forEach(p => { postById[p.id] = p; });

    const deptCovered = {};
    function coverDept(d, postId, pid) {
      if (postId !== 'gate' && postId !== 'admin') return;
      const dept = String(((ctx.byId[pid] || {}).department) || '').trim();
      if (!dept) return;
      if (!deptCovered[d]) deptCovered[d] = new Set();
      deptCovered[d].add(dept);
    }
    function place(d, postId, i, pid) {
      A[d][postId][i] = pid; dayOf[d][pid] = postId; count[pid]++;
      postCount[pid][postId] = (postCount[pid][postId] || 0) + 1;
      coverDept(d, postId, pid);
      const f = weekendStart(d, S); if (f) wkCount[pid][f] = (wkCount[pid][f] || 0) + 1;
    }
    // pins first
    ctx.dates.forEach(d => ctx.posts.forEach(post => {
      const arr = A[d][post.id]; if (!arr) return;
      const pp = (ctx.pins[d] || {})[post.id] || [];
      for (let i = 0; i < arr.length; i++) if (pp[i] && ctx.byId[pp[i]] && !dayOf[d][pp[i]]) place(d, post.id, i, pp[i]);
    }));

    function dutyOn(pid, d) { if (ctx.dateSet.has(d)) return dayOf[d][pid] || null; return (ctx.histDay[d] && ctx.histDay[d][pid]) || null; }
    const prevCache = {};
    function prevWorkers(fri) {
      if (prevCache[fri]) return prevCache[fri];
      const set = new Set();
      weekendDays(addDays(fri, -7), S).forEach(d => ctx.personnel.forEach(p => { if (dutyOn(p.id, d)) set.add(p.id); }));
      if (fri === ctx.firstFri) ctx.manualPrev.forEach(id => set.add(id));
      prevCache[fri] = set; return set;
    }

    function cost(p, post, slotIdx, d) {
      const carried = (ctx.priorCount[p.id] || 0) + count[p.id];
      const postCarried = ((ctx.priorPost[p.id] || {})[post.id] || 0) + (postCount[p.id][post.id] || 0);
      let c = S.wFair * carried + S.wPostRepeat * postCarried;
      const prev = dutyOn(p.id, addDays(d, -1)), next = dutyOn(p.id, addDays(d, 1));
      if (b2bConflict(ctx, post, prev)) c += S.wBackToBack;
      if (b2bConflict(ctx, post, next)) c += S.wBackToBack;
      const f = weekendStart(d, S);
      if (f) {
        if (prevWorkers(f).has(p.id)) c += isCore(d) ? S.wWeekendCore : S.wWeekendFri;
        if (wkCount[p.id][f]) c += S.wSecondWeekendDay * wkCount[p.id][f];
      }
      const comp = post.composition && post.composition[slotIdx];
      if (comp && comp !== 'any' && rankGroup(p.rank) !== comp) c += S.wComposition;
      return c;
    }

    const UNASSIGNED = 'Unassigned';
    function deptKey(p) {
      const name = String((p && p.department) || '').trim();
      return name || UNASSIGNED;
    }
    const namedDepts = [];
    ctx.people.forEach(p => {
      const k = deptKey(p);
      if (k !== UNASSIGNED && namedDepts.indexOf(k) < 0) namedDepts.push(k);
    });
    namedDepts.sort((a, b) => a.localeCompare(b));
    const postOrder = { gate: 0, admin: 1, csoc: 2, dc: 3, forensic: 4 };

    for (let dayIndex = 0; dayIndex < ctx.dates.length; dayIndex++) {
      const d = ctx.dates[dayIndex];
      const open = [];
      ctx.posts.forEach(post => { const arr = A[d][post.id]; if (arr) arr.forEach((x, i) => { if (!x) open.push({ post, i }); }); });
      const start = namedDepts.length ? dayIndex % namedDepts.length : 0;
      const rotation = namedDepts.slice(start).concat(namedDepts.slice(0, start));
      const onDutyCount = {};
      Object.keys(dayOf[d] || {}).forEach(pid => {
        const person = ctx.byId[pid];
        if (!person) return;
        const k = deptKey(person);
        onDutyCount[k] = (onDutyCount[k] || 0) + 1;
      });
      function members(dept) { return ctx.people.filter(p => deptKey(p) === dept); }
      function canTake(p, slot) {
        if (dayOf[d][p.id]) return false;
        if (!(p.posts || []).includes(slot.post.id)) return false;
        if (ctx.avail[d][p.id]) return false;
        if (restConflict(ctx, dutyOn, p.id, d, slot.post)) return false;
        return true;
      }
      function deptCanFill(dept) { return members(dept).some(p => open.some(s => canTake(p, s))); }
      let cursor = 0;
      while (open.length) {
        const namedEligible = rotation.filter(deptCanFill);
        let chosen = null;
        if (namedEligible.length) {
          let minC = Infinity;
          namedEligible.forEach(dept => { const n = onDutyCount[dept] || 0; if (n < minC) minC = n; });
          for (let k = 0; k < rotation.length; k++) {
            const dept = rotation[(cursor + k) % rotation.length];
            if (namedEligible.indexOf(dept) >= 0 && (onDutyCount[dept] || 0) === minC) {
              chosen = dept;
              cursor = (rotation.indexOf(dept) + 1) % rotation.length;
              break;
            }
          }
        } else if (deptCanFill(UNASSIGNED)) chosen = UNASSIGNED;
        if (!chosen) break;
        const pool = members(chosen);
        let best = null;
        for (let si = 0; si < open.length; si++) {
          const s = open[si];
          let bestP = null, bestC = Infinity;
          for (const p of pool) {
            if (!canTake(p, s)) continue;
            const c = cost(p, s.post, s.i, d) + rng() * (noise ? 0.01 : 0);
            if (c < bestC) { bestC = c; bestP = p; }
          }
          if (!bestP) continue;
          const ord = ((postOrder[s.post.id] != null ? postOrder[s.post.id] : 9) * 10) + s.i;
          if (!best || bestC < best.c - 1e-9 || (Math.abs(bestC - best.c) <= 1e-9 && ord < best.ord)) best = { s, p: bestP, c: bestC, ord, si };
        }
        if (!best) break;
        place(d, best.s.post.id, best.s.i, best.p.id);
        onDutyCount[chosen] = (onDutyCount[chosen] || 0) + 1;
        open.splice(best.si, 1);
      }
    }
    return A;
  }

  // ---------- validation (used for scoring and for manual edits) ----------
  function validate(input, A) { return validateCtx(makeContext(input), A); }

  function validateCtx(ctx, A) {
    const S = ctx.S;
    const L = makeLookup(ctx, A);
    const warnings = [];
    const departmentReport = [];
    const postById = {}; ctx.posts.forEach(p => { postById[p.id] = p; });
    let score = 0;
    const counts = {}; ctx.personnel.forEach(p => { counts[p.id] = { total: 0, posts: {}, weekend: 0, dates: [] }; });
    const name = id => displayName(ctx.byId[id]) || id;
    const add = (level, type, msg, extra, w) => { warnings.push(Object.assign({ level, type, msg }, extra || {})); score += w || 0; };
    const noDept = ctx.people.filter(p => !String(p.department || '').trim() && (p.posts || []).length);
    if (noDept.length) add('warn', 'unassigned', 'No department set (used only after every department has had a turn): ' + noDept.map(p => name(p.id)).join(', '), {}, 0);

    ctx.dates.forEach(d => {
      const day = A[d] || {};
      const assigned = new Set();
      ctx.posts.forEach(post => (day[post.id] || []).forEach(pid => { if (pid) assigned.add(pid); }));
      const seen = {};
      ctx.posts.forEach(post => {
        const arr = day[post.id];
        if (!postActiveOn(post, d)) { if (arr && arr.some(Boolean)) add('error', 'inactive', `${post.name} has no duty on ${label(d)}`, { date: d, postId: post.id }, S.wHard); return; }
        (arr || []).forEach((pid, i) => {
          if (!pid) {
            const why = unfilledReason(ctx, L.dutyOn, d, post, assigned);
            add('warn', 'unfilled', `${label(d)}: ${post.name} slot ${i + 1} left empty — ${why}`, { date: d, postId: post.id, slot: i }, S.wUnfilled);
            return;
          }
          const p = ctx.byId[pid];
          if (!p) { add('error', 'unknown', `${label(d)}: unknown person in ${post.name}`, { date: d, postId: post.id, slot: i }, S.wHard); return; }
          const c = counts[pid]; c.total++; c.posts[post.id] = (c.posts[post.id] || 0) + 1; c.dates.push(d);
          if (weekendStart(d, S)) c.weekend++;
          if (seen[pid]) add('error', 'double', `${label(d)}: ${name(pid)} has two duties (${seen[pid]} and ${post.name})`, { date: d, postId: post.id, slot: i, personId: pid }, S.wHard);
          seen[pid] = post.name;
          const st = ctx.avail[d][pid];
          if (st) add('error', 'unavailable', `${label(d)}: ${name(pid)} is on ${st}`, { date: d, postId: post.id, slot: i, personId: pid }, S.wHard);
          if (!(p.posts || []).includes(post.id)) add('error', 'ineligible', `${label(d)}: ${name(pid)} is not in the ${post.name} pool`, { date: d, postId: post.id, slot: i, personId: pid }, S.wHard);
          if (p.active === false) add('warn', 'inactive-person', `${label(d)}: ${name(pid)} is marked inactive`, { date: d, postId: post.id, slot: i, personId: pid }, 500);
          const comp = post.composition && post.composition[i];
          if (comp && comp !== 'any' && rankGroup(p.rank) !== comp) add('info', 'composition', `${label(d)}: ${post.name} slot ${i + 1} prefers ${GROUP_LABEL[comp] || comp}, has ${name(pid)}`, { date: d, postId: post.id, slot: i, personId: pid }, S.wComposition);
          const prevDate = addDays(d, -1);
          const prevPost = L.dutyOn(pid, prevDate);
          if (dutyIs24h(ctx, prevPost)) {
            const prevName = String(prevPost).split('|').map(id => (ctx.postById[id] && ctx.postById[id].name) || id).join(' and ');
            add('error', 'rest24', `${name(pid)} did a 24-hour duty (${prevName}) on ${label(prevDate)} and must be off on ${label(d)} — not ${post.name}`, { date: d, postId: post.id, slot: i, personId: pid }, S.wHard);
          } else if (b2bConflict(ctx, post, prevPost)) {
            add('warn', 'backtoback', `${name(pid)} on duty two days running (${label(prevDate)} and ${label(d)})`, { date: d, postId: post.id, slot: i, personId: pid }, S.wBackToBack);
          }
          const nextDate = addDays(d, 1);
          const nextPost = L.dutyOn(pid, nextDate);
          if (postIs24h(post) && nextPost && !ctx.dateSet.has(nextDate)) {
            add('error', 'rest24', `${name(pid)} is on 24-hour duty (${post.name}) on ${label(d)} but is also on duty on ${label(nextDate)} — the next day must be completely off`, { date: d, postId: post.id, slot: i, personId: pid }, S.wHard);
          }
        });
      });
      const tally = {};
      const could = {};
      function keyOf(p) { const n = String((p && p.department) || '').trim(); return n || 'Unassigned'; }
      ctx.people.forEach(p => {
        const k = keyOf(p);
        const able = ctx.posts.some(post => post.slots > 0 && postActiveOn(post, d) && (p.posts || []).includes(post.id) && !ctx.avail[d][p.id] && !restConflict(ctx, L.dutyOn, p.id, d, post));
        if (able) could[k] = true;
      });
      Object.keys(day).forEach(postId => (day[postId] || []).forEach(pid => {
        if (!pid) return;
        const k = keyOf(ctx.byId[pid]);
        tally[k] = (tally[k] || 0) + 1;
      }));
      const named = Object.keys(could).filter(k => k !== 'Unassigned').sort((a, b) => a.localeCompare(b));
      const missing = named.filter(k => could[k] && !tally[k]);
      const doubled = Object.keys(tally).filter(k => tally[k] >= 2);
      const represented = Object.keys(tally).sort((a, b) => a.localeCompare(b)).map(k => k + ' (' + tally[k] + ')');
      departmentReport.push({ date: d, represented, missing, doubled });
      if (doubled.length && missing.length) {
        add('warn', 'department', `${label(d)}: ${doubled.map(k => k + ' has ' + tally[k]).join(', ')} on duty while ${missing.join(', ')} had eligible people and nobody on duty`, { date: d, department: missing[0] }, S.wDepartment);
      } else missing.forEach(dept => {
        add('warn', 'department', `${label(d)}: ${dept} had people available but nobody from that department is on duty`, { date: d, department: dept }, S.wDepartment);
      });
    });

    // weekends
    const weekendReport = [];
    const fris = []; ctx.dates.forEach(d => { const f = weekendStart(d, S); if (f && fris.indexOf(f) < 0) fris.push(f); });
    fris.forEach(f => {
      const prev = L.prevWeekendWorkers(f);
      const rep = { fri: f, prevWorkers: [...prev], fullOff: [], coreOnly: [], notGiven: [] };
      prev.forEach(pid => {
        const p = ctx.byId[pid]; if (!p || p.active === false) return;
        const days = weekendDays(f, S).filter(d => L.dutyOn(pid, d));
        const core = days.filter(isCore);
        if (!days.length) rep.fullOff.push(pid);
        else if (!core.length) { rep.coreOnly.push(pid); add('warn', 'weekend', `${name(pid)} was on duty last weekend and should have Fri–Sun off, but is on duty ${days.map(label).join(', ')} because of a shortage`, { personId: pid, date: days[0] }, S.wWeekendFri); }
        else { rep.notGiven.push(pid); add('warn', 'weekend', `${name(pid)} was on duty last weekend and should have Fri–Sun off, but is on duty ${days.map(label).join(', ')} because of a shortage`, { personId: pid, date: core[0] }, S.wWeekendCore * core.length + (days.length - core.length) * S.wWeekendFri); }
      });
      weekendReport.push(rep);
    });

    // Rank-group figures are for the summary. The score equalises (this roster + last fortnight)
    // across eligible people, and spreads each person over the posts they can stand.
    const groups = {};
    const loads = [];
    ctx.people.forEach(p => {
      if (!(p.posts || []).length) return;
      const availDays = ctx.dates.filter(d => !ctx.avail[d][p.id]).length;
      if (availDays < ctx.dates.length / 2) return;
      const g = rankGroup(p.rank); (groups[g] = groups[g] || []).push(counts[p.id].total);
      const load = counts[p.id].total + (ctx.priorCount[p.id] || 0);
      loads.push(load);
      const posts = p.posts;
      if (posts.length > 1) {
        const ns = posts.map(id => (counts[p.id].posts[id] || 0) + ((ctx.priorPost[p.id] || {})[id] || 0));
        const pMean = ns.reduce((a, b) => a + b, 0) / ns.length;
        ns.forEach(n => { score += S.wPostRepeat * (n - pMean) * (n - pMean); });
      }
    });
    const fairness = {};
    Object.keys(groups).forEach(g => {
      const arr = groups[g]; const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
      fairness[g] = { mean: Math.round(mean * 100) / 100, min: Math.min(...arr), max: Math.max(...arr) };
    });
    let balance = null;
    if (loads.length) {
      const mean = loads.reduce((a, b) => a + b, 0) / loads.length;
      balance = { mean: Math.round(mean * 100) / 100, min: Math.min(...loads), max: Math.max(...loads) };
      loads.forEach(x => { score += S.wSpread * (x - mean) * (x - mean); });
    }

    return { warnings, counts, score, weekendReport, fairness, balance, priorCount: ctx.priorCount, departmentReport };
  }

  // local improvement: try replacing / swapping unpinned cells while the score improves
  function improve(ctx, A, maxPasses) {
    const isPinned = (d, postId, i) => !!(((ctx.pins[d] || {})[postId] || [])[i]);
    const dutyOn = (pid, d) => dutyOnAssignment(ctx, A, pid, d);
    let cur = validateCtx(ctx, A);
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (const d of ctx.dates) {
        const day = A[d];
        const cells = [];
        ctx.posts.forEach(post => (day[post.id] || []).forEach((x, i) => { if (!isPinned(d, post.id, i)) cells.push([post, i]); }));
        for (const [post, i] of cells) {
          const onDuty = new Set(); Object.keys(day).forEach(k => day[k].forEach(x => x && onDuty.add(x)));
          const orig = day[post.id][i];
          // replace with someone off duty that day, and not owed a 24-hour rest day
          for (const p of ctx.people) {
            if (p.id === orig || onDuty.has(p.id) || !(p.posts || []).includes(post.id) || ctx.avail[d][p.id]) continue;
            if (restConflict(ctx, dutyOn, p.id, d, post)) continue;
            day[post.id][i] = p.id;
            const v = validateCtx(ctx, A);
            if (v.score < cur.score - 1e-9) { cur = v; improved = true; onDuty.delete(orig); onDuty.add(p.id); break; }
            day[post.id][i] = orig;
          }
          // swap with another unpinned cell on the same day
          const a = day[post.id][i];
          for (const [post2, j] of cells) {
            if (post2 === post && j === i) continue;
            const b = day[post2.id][j];
            if (!a || !b) continue;
            const pa = ctx.byId[a], pb = ctx.byId[b];
            if (!(pa.posts || []).includes(post2.id) || !(pb.posts || []).includes(post.id)) continue;
            if (restConflict(ctx, dutyOn, b, d, post) || restConflict(ctx, dutyOn, a, d, post2)) continue;
            day[post.id][i] = b; day[post2.id][j] = a;
            const v = validateCtx(ctx, A);
            if (v.score < cur.score - 1e-9) { cur = v; improved = true; break; }
            day[post.id][i] = a; day[post2.id][j] = b;
          }
        }
      }
      if (!improved) break;
    }
    return cur;
  }

  function generate(input) {
    const ctx = makeContext(input);
    const S = ctx.S;
    const seed = String(input.seed == null ? 1 : input.seed);
    const iters = Math.max(1, S.iterations | 0);
    // seed-dependent candidate order so 'Reshuffle' explores different equally-good rosters
    const srng = mulberry32(hashStr('order:' + seed));
    ctx.people = ctx.people.map(p => [srng(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const results = [];
    for (let it = 0; it < iters; it++) {
      const rng = mulberry32(hashStr(seed + ':' + it));
      const A = buildOnce(ctx, rng, it === 0 ? 0 : S.noise);
      results.push({ A, v: validateCtx(ctx, A), it });
    }
    results.sort((x, y) => x.v.score - y.v.score || x.it - y.it);
    let best = null;
    for (const r of results.slice(0, S.polishTop)) {
      r.v = improve(ctx, r.A, S.polishPasses);
      if (!best || r.v.score < best.v.score) best = r;
    }
    return Object.assign({ assignments: best.A }, best.v);
  }

  return { generate, validate, makeContext, validateCtx, dateRange, addDays, dow, label, rankGroup, statusOn, postActiveOn, postIs24h, displayName, weekendStart, weekendDays,
    RANKS, RANK_GROUP, GROUP_LABEL, STATUS_TYPES, DAY_NAMES, DEFAULT_SETTINGS, TWENTY_FOUR_HOUR_POSTS };
});
