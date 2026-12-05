const assert = require('assert');
const G = require('../src/generator');
const Seed = require('../src/seed');

function run(title, data, pins) {
  const input = Object.assign({}, data, { startDate: '2026-12-01', endDate: '2026-12-08', seed: 1, pins: pins || {} });
  const t0 = Date.now();
  const res = G.generate(input);
  const ms = Date.now() - t0;
  console.log(`\n=== ${title} (${ms} ms) ===`);
  const byId = Object.fromEntries(data.personnel.map(p => [p.id, p]));
  for (const d of G.dateRange(input.startDate, input.endDate)) {
    const day = res.assignments[d];
    console.log(G.label(d) + ':  ' + data.posts.filter(p => day[p.id]).map(p => p.name + ': ' + day[p.id].map(id => id ? byId[id].rank + ' ' + byId[id].name : '---').join(', ')).join(' | '));
  }
  const errors = res.warnings.filter(w => w.level === 'error');
  const warns = res.warnings.filter(w => w.level === 'warn');
  const infos = res.warnings.filter(w => w.level === 'info');
  console.log('Duties:', data.personnel.filter(p => p.active).map(p => `${p.name}=${res.counts[p.id].total}`).join(' '));
  console.log('Fairness:', JSON.stringify(res.fairness));
  res.weekendReport.forEach(r => console.log(`Weekend ${r.fri}: full Fri-Sun off: ${r.fullOff.join(',')}; Sat-Sun only: ${r.coreOnly.join(',') || '-'}; not given: ${r.notGiven.join(',') || '-'}`));
  console.log(`errors=${errors.length} warnings=${warns.length} info=${infos.length}`);
  warns.concat(infos).forEach(w => console.log('  [' + w.level + '] ' + w.msg));

  // ---- hard rule checks (independent of validate) ----
  for (const d of G.dateRange(input.startDate, input.endDate)) {
    const day = res.assignments[d]; const seen = new Set();
    for (const post of data.posts) {
      if (!G.postActiveOn(post, d)) { assert(!day[post.id] || !day[post.id].some(Boolean), `${post.id} active on ${d}`); continue; }
      for (const pid of day[post.id]) {
        if (!pid) continue;
        assert(!seen.has(pid), `double duty ${pid} ${d}`); seen.add(pid);
        assert(byId[pid].posts.includes(post.id), `${pid} not eligible for ${post.id}`);
        assert(!G.statusOn(pid, d, data.statuses), `${pid} unavailable on ${d}`);
      }
    }
    if (d <= '2026-12-06') assert(!seen.has('kirui'), 'Kirui allocated while off');
    if (G.dow(d) === 0 || G.dow(d) === 6) assert(!day.forensic, 'forensic on weekend');
  }
  assert.strictEqual(errors.length, 0, 'validate reported hard errors: ' + errors.map(w => w.msg).join(' | '));
  assertNo24hRestOrDouble(res, data);
  // determinism
  const again = G.generate(input);
  assert.deepStrictEqual(again.assignments, res.assignments, 'not deterministic');
  return res;
}

function postIs24h(data, postId) {
  const post = data.posts.find(p => p.id === postId);
  if (post) return G.postIs24h(post);
  return postId === 'gate' || postId === 'admin' || postId === 'csoc' || postId === 'dc';
}

function assertNo24hRestOrDouble(res, data) {
  const duty = {};
  Object.keys(data.history || {}).forEach(d => {
    duty[d] = {};
    Object.keys(data.history[d] || {}).forEach(postId => (data.history[d][postId] || []).forEach(pid => { if (pid) duty[d][pid] = postId; }));
  });
  Object.keys(res.assignments).sort().forEach(d => {
    duty[d] = {};
    const seen = new Set();
    data.posts.forEach(post => (res.assignments[d][post.id] || []).forEach(pid => {
      if (!pid) return;
      assert(!seen.has(pid), `two posts on ${d} for ${pid}`);
      seen.add(pid);
      const prev = G.addDays(d, -1);
      const prevPost = duty[prev] && duty[prev][pid];
      if (prevPost && String(prevPost).split('|').some(id => postIs24h(data, id))) {
        assert.fail(`${pid} on ${post.id} ${d} after 24-hour ${prevPost} on ${prev}`);
      }
      duty[d][pid] = post.id;
    }));
  });
  assert.strictEqual(res.warnings.filter(w => w.type === 'rest24').length, 0, 'rest24 flagged on a generated roster');
  assert.strictEqual(res.warnings.filter(w => w.type === 'double').length, 0, 'double duty flagged on a generated roster');
}

const data = Seed.create();
assert.deepStrictEqual(data.personnel.filter(p => p.posts.includes('csoc')).map(p => p.id).sort(), ['muna', 'mwakio', 'mwangi', 'odep', 'omondi', 'sang']);
assert.deepStrictEqual(data.personnel.filter(p => p.posts.includes('dc')).map(p => p.id).sort(), ['bakari', 'kalawa', 'miano', 'murimi', 'njogu']);
assert.deepStrictEqual(data.personnel.find(p => p.id === 'omondi').posts, ['csoc']);
assert.deepStrictEqual(data.personnel.find(p => p.id === 'kalawa').posts, ['dc']);
assert.deepStrictEqual(data.posts.find(p => p.id === 'gate').composition, ['sgt', 'sgt', 'cpl']);
assert.deepStrictEqual(data.posts.find(p => p.id === 'admin').composition, ['sgt']);
['gate', 'admin', 'csoc', 'dc'].forEach(id => assert.strictEqual(G.postIs24h(data.posts.find(p => p.id === id)), true, id));
assert.strictEqual(G.postIs24h(data.posts.find(p => p.id === 'forensic')), false);

const r1 = run('Auto-generate, no pins', data);
assert.strictEqual(r1.warnings.filter(w => w.type === 'unfilled').length, 0, 'unfilled slots: ' + r1.warnings.filter(w => w.type === 'unfilled').map(w => w.msg).join(' | '));
// Saturday and Sunday cannot be the same people (24-hour rest), so a few last-weekend workers
// stand one weekend day. Most of them still get Fri–Sun off.
assert(r1.weekendReport[0].fullOff.length > r1.weekendReport[0].notGiven.length, 'weekend off was not preferred');
// A 24-hour duty is never followed by another duty. A soft back-to-back warning, if any, is only after a day duty.
r1.warnings.filter(w => w.type === 'backtoback').forEach(w => {
  const prev = G.addDays(w.date, -1);
  const prevPost = (data.history[prev] && Object.keys(data.history[prev]).find(postId => (data.history[prev][postId] || []).includes(w.personId)))
    || (r1.assignments[prev] && Object.keys(r1.assignments[prev]).find(postId => (r1.assignments[prev][postId] || []).includes(w.personId)));
  assert(prevPost && !postIs24h(data, prevPost), 'soft back-to-back after a 24-hour post: ' + w.msg);
});

// Anthony's fixed picks: Tue 01/12 as agreed, DC/CCTV and Forensic lists from t14u
const pins = {
  '2026-12-01': { gate: ['mumo', 'chemrot', 'matheka'], admin: ['mutugi'], csoc: ['mwakio'], dc: ['njogu'], forensic: ['kibinge'] },
  '2026-12-02': { dc: ['bakari'], forensic: ['mutunga'] },
  '2026-12-03': { dc: ['kalawa'], forensic: ['mumo'] },
  '2026-12-04': { dc: ['bakari'], forensic: ['ndegwa'] },
  '2026-12-05': { dc: ['murimi'] },
  '2026-12-06': { dc: ['njogu'] },
  '2026-12-07': { dc: ['kalawa'], forensic: ['mutugi'] },
  '2026-12-08': { dc: ['bakari'], forensic: ['chemrot'] }
};
// Kibinge is 'Spte' (pinned on forensic, he is in forensic pool)
const r2 = run('With pinned Tue 01/12 + DC/Forensic picks', data, pins);
for (const d of Object.keys(pins)) for (const post of Object.keys(pins[d])) assert.deepStrictEqual(r2.assignments[d][post], pins[d][post], 'pin not kept');

// reshuffle gives a (usually) different but still valid roster
run('Reshuffle seed 7', data, pins);
const r3 = G.generate(Object.assign({}, data, { startDate: '2026-12-01', endDate: '2026-12-08', seed: 7, pins }));
assert.strictEqual(r3.warnings.filter(w => w.level === 'error').length, 0);

// validate catches manual violations
const bad = JSON.parse(JSON.stringify(r2.assignments));
bad['2026-12-02'].csoc = ['kirui'];
const v = G.validate(Object.assign({}, data, { startDate: '2026-12-01', endDate: '2026-12-08' }), bad);
assert(v.warnings.some(w => w.type === 'unavailable'), 'unavailable not flagged');
assert(v.warnings.some(w => w.type === 'ineligible'), 'ineligible not flagged');

// ---- focused rule tests (small rosters) ----
const fast = { iterations: 8, polishTop: 2, polishPasses: 2, noise: 0 };
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
function person(id, name, posts) { return { id, rank: 'Sgt', name, posts, active: true }; }

function tiny(extra) {
  return Object.assign({
    startDate: '2026-12-01', endDate: '2026-12-02', seed: 1,
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS, twentyFourHour: true },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS, twentyFourHour: true },
      { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5], twentyFourHour: false }
    ],
    personnel: [person('a', 'Alpha', ['gate', 'admin', 'forensic']), person('b', 'Bravo', ['gate', 'admin'])],
    statuses: [], history: {}, lastWeekend: { ids: [] }, settings: fast, pins: {}
  }, extra || {});
}

// History: 24-hour DC on the day before the roster blocks every post, including Forensic.
{
  const input = tiny({
    endDate: '2026-12-01',
    personnel: [person('a', 'Alpha', ['gate', 'admin', 'forensic', 'dc'])],
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5] },
      { id: 'dc', name: 'DC/CCTV', slots: 1, days: ALL_DAYS, allowBackToBack: true, twentyFourHour: false }
    ],
    history: { '2026-11-30': { dc: ['a'] } }
  });
  const res = G.generate(input);
  assert.strictEqual(res.assignments['2026-12-01'].gate[0], null, 'gate filled the day after DC');
  assert.strictEqual(res.assignments['2026-12-01'].forensic[0], null, 'forensic filled the day after DC');
  assert.strictEqual(res.warnings.filter(w => w.level === 'error').length, 0, 'broke a rule instead of leaving the slot empty');
  const empty = res.warnings.filter(w => w.type === 'unfilled');
  assert(empty.length >= 2, 'missing unfilled flags');
  empty.forEach(w => assert(/24-hour rest rule/i.test(w.msg), w.msg));
}

// Forensic on D may be followed by Gate or Admin on D+1, even if the post was flagged 24-hour by mistake.
{
  const input = tiny({
    personnel: [person('a', 'Alpha', ['gate', 'admin', 'forensic'])],
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS, twentyFourHour: true },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS, twentyFourHour: true },
      { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5], twentyFourHour: true }
    ],
    pins: { '2026-12-01': { forensic: ['a'] } }
  });
  const res = G.generate(input);
  assert.strictEqual(res.assignments['2026-12-01'].forensic[0], 'a');
  const nextGate = res.assignments['2026-12-02'].gate[0];
  const nextAdmin = res.assignments['2026-12-02'].admin[0];
  assert(nextGate === 'a' || nextAdmin === 'a', 'Forensic was not followed by Gate or Admin');
  assert(!(nextGate === 'a' && nextAdmin === 'a'), 'same person on two posts');
  assert.strictEqual(res.warnings.filter(w => w.type === 'rest24').length, 0);
}

// Gate on D must not be followed by Forensic (or anything else) on D+1.
{
  const input = tiny({
    personnel: [person('a', 'Alpha', ['gate', 'forensic'])],
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5], twentyFourHour: true }
    ],
    pins: { '2026-12-01': { gate: ['a'] } }
  });
  const res = G.generate(input);
  assert.strictEqual(res.assignments['2026-12-02'].forensic[0], null, 'worked the day after Gate');
  assert.strictEqual(res.assignments['2026-12-02'].gate[0], null, 'worked Gate again the next day');
  const flagged = res.warnings.find(w => w.type === 'unfilled' && w.postId === 'forensic' && w.date === '2026-12-02');
  assert(flagged && /24-hour rest rule/i.test(flagged.msg), flagged && flagged.msg);
  assert.strictEqual(res.warnings.filter(w => w.level === 'error').length, 0);
}

// CSOC is 24-hour even when the saved post forgot the flag.
{
  const input = tiny({
    personnel: [person('a', 'Alpha', ['csoc', 'gate'])],
    posts: [
      { id: 'csoc', name: 'CSOC', slots: 1, days: ALL_DAYS, allowBackToBack: true },
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS }
    ]
  });
  const res = G.generate(input);
  assert(res.assignments['2026-12-01'].csoc[0] === 'a' || res.assignments['2026-12-01'].gate[0] === 'a');
  if (res.assignments['2026-12-01'].csoc[0] === 'a' || res.assignments['2026-12-01'].gate[0] === 'a') {
    assert.strictEqual(res.assignments['2026-12-02'].csoc[0], null);
    assert.strictEqual(res.assignments['2026-12-02'].gate[0], null);
  }
  assert(res.warnings.some(w => w.type === 'unfilled' && /cannot fill without breaking a rule/i.test(w.msg)));
}

// One person cannot hold Gate and Admin on the same day; the other slot is flagged.
{
  const input = tiny({
    endDate: '2026-12-01',
    personnel: [person('a', 'Alpha', ['gate', 'admin'])],
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS }
    ]
  });
  const res = G.generate(input);
  const ids = [res.assignments['2026-12-01'].gate[0], res.assignments['2026-12-01'].admin[0]].filter(Boolean);
  assert.strictEqual(ids.length, 1, 'filled both posts with one person or filled neither');
  assert.strictEqual(new Set(ids).size, ids.length);
  const flagged = res.warnings.find(w => w.type === 'unfilled');
  assert(flagged && /already on another post today/i.test(flagged.msg), flagged && flagged.msg);
}

// Manual edits that break the 24-hour rule or double-book a day are errors, not silent.
{
  const input = tiny({ personnel: [person('a', 'Alpha', ['gate', 'admin', 'forensic'])] });
  const after24 = { '2026-12-01': { gate: ['a'], admin: [null], forensic: [null] }, '2026-12-02': { gate: [null], admin: ['a'], forensic: [null] } };
  const v24 = G.validate(input, after24);
  assert(v24.warnings.some(w => w.type === 'rest24' && w.level === 'error'), '24-hour rest not flagged');
  const afterForensic = { '2026-12-01': { gate: [null], admin: [null], forensic: ['a'] }, '2026-12-02': { gate: ['a'], admin: [null], forensic: [null] } };
  const vF = G.validate(input, afterForensic);
  assert(!vF.warnings.some(w => w.type === 'rest24'), 'Forensic then Gate was treated as 24-hour rest');
  const afterAdmin = { '2026-12-01': { gate: [null], admin: [null], forensic: ['a'] }, '2026-12-02': { gate: [null], admin: ['a'], forensic: [null] } };
  const vA = G.validate(input, afterAdmin);
  assert(!vA.warnings.some(w => w.type === 'rest24'), 'Forensic then Admin was treated as 24-hour rest');
  const doubled = { '2026-12-01': { gate: ['a'], admin: ['a'], forensic: [null] }, '2026-12-02': { gate: [null], admin: [null], forensic: [null] } };
  const vD = G.validate(input, doubled);
  assert(vD.warnings.some(w => w.type === 'double' && w.level === 'error'), 'two posts the same day not flagged');
}

// Equal totals when everyone can take the same day duty. 4 slots, 3 people -> 2, 1, 1.
{
  const input = tiny({
    startDate: '2026-12-07', endDate: '2026-12-10',
    posts: [{ id: 'watch', name: 'Watch', slots: 1, days: ALL_DAYS, twentyFourHour: false, allowBackToBack: true }],
    personnel: [person('a', 'Alpha', ['watch']), person('b', 'Bravo', ['watch']), person('c', 'Charlie', ['watch'])],
    settings: Object.assign({}, fast, { avoidBackToBack: false, weekendIncludesFriday: false, polishPasses: 4 })
  });
  const res = G.generate(input);
  const totals = ['a', 'b', 'c'].map(id => res.counts[id].total);
  assert.strictEqual(Math.max(...totals) - Math.min(...totals), 1, 'duty totals ' + totals.join(','));
  assert.strictEqual(res.warnings.filter(w => w.level === 'error').length, 0);
}

// Recent history counts: the person who already stood three days gets none of the next three.
{
  const input = tiny({
    startDate: '2026-12-07', endDate: '2026-12-09',
    posts: [{ id: 'watch', name: 'Watch', slots: 1, days: ALL_DAYS, twentyFourHour: false, allowBackToBack: true }],
    personnel: [person('a', 'Alpha', ['watch']), person('b', 'Bravo', ['watch']), person('c', 'Charlie', ['watch'])],
    history: {
      '2026-12-04': { watch: ['a'] },
      '2026-12-05': { watch: ['a'] },
      '2026-12-06': { watch: ['a'] }
    },
    settings: Object.assign({}, fast, { avoidBackToBack: false, weekendIncludesFriday: false })
  });
  const res = G.generate(input);
  assert.strictEqual(res.counts.a.total, 0, 'loaded person was given more duties');
  assert.strictEqual(res.counts.b.total + res.counts.c.total, 3);
}

// Prefer the post a person has done least.
{
  const input = tiny({
    startDate: '2026-12-07', endDate: '2026-12-10',
    posts: [
      { id: 'desk', name: 'Desk', slots: 1, days: ALL_DAYS, twentyFourHour: false, allowBackToBack: true },
      { id: 'patrol', name: 'Patrol', slots: 1, days: ALL_DAYS, twentyFourHour: false, allowBackToBack: true }
    ],
    personnel: [person('a', 'Alpha', ['desk', 'patrol'])],
    history: {
      '2026-12-01': { patrol: ['a'] },
      '2026-12-02': { patrol: ['a'] },
      '2026-12-03': { patrol: ['a'] }
    },
    settings: Object.assign({}, fast, { avoidBackToBack: false, weekendIncludesFriday: false, wFair: 0 })
  });
  const res = G.generate(input);
  assert(res.counts.a.posts.desk > (res.counts.a.posts.patrol || 0), 'did not prefer the less-used post ' + JSON.stringify(res.counts.a.posts));
}

// A ticked person is kept off the weekend when someone else can stand it, and warned when they cannot.
{
  const posts = [{ id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS, twentyFourHour: true }];
  const both = tiny({
    startDate: '2026-12-05', endDate: '2026-12-05',
    posts,
    personnel: [person('a', 'Alpha', ['gate']), person('b', 'Bravo', ['gate'])],
    lastWeekend: { fri: '2026-11-27', ids: ['b'] },
    settings: fast
  });
  const covered = G.generate(both);
  assert.notStrictEqual(covered.assignments['2026-12-05'].gate[0], 'b', 'ticked person used while someone else was free');
  assert(!covered.warnings.some(w => w.type === 'weekend' && w.personId === 'b'), 'warned even though the ticked person was off');
  const only = tiny({
    startDate: '2026-12-05', endDate: '2026-12-05',
    posts,
    personnel: [person('b', 'Bravo', ['gate'])],
    lastWeekend: { fri: '2026-11-27', ids: ['b'] },
    settings: fast
  });
  const short = G.generate(only);
  assert.strictEqual(short.assignments['2026-12-05'].gate[0], 'b');
  assert(short.warnings.some(w => w.type === 'weekend' && /shortage/i.test(w.msg)), 'shortage warning missing');
}

// Each department has someone on Gate or Admin when that is possible.
{
  function member(id, name, dept) { return { id, rank: 'Sgt', name, posts: ['gate', 'admin'], active: true, department: dept }; }
  const people = [member('a1', 'A1', 'Alpha'), member('a2', 'A2', 'Alpha'), member('b1', 'B1', 'Bravo'), member('b2', 'B2', 'Bravo'), member('x', 'Blank', '')];
  const input = tiny({
    startDate: '2026-12-01', endDate: '2026-12-02',
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS }
    ],
    personnel: people,
    settings: fast
  });
  const res = G.generate(input);
  for (const d of ['2026-12-01', '2026-12-02']) {
    const ids = [res.assignments[d].gate[0], res.assignments[d].admin[0]].filter(Boolean);
    const depts = new Set(ids.map(id => people.find(p => p.id === id).department).filter(Boolean));
    assert(depts.has('Alpha') && depts.has('Bravo'), d + ' departments ' + [...depts].join(','));
  }
  assert.strictEqual(res.warnings.filter(w => w.type === 'department').length, 0);
  assert(!res.warnings.some(w => w.type === 'department' && w.department === ''), 'blank department was required');
}

// A department with nobody available is not accused of missing the round. One that could work is named.
{
  const input = tiny({
    endDate: '2026-12-01',
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS }
    ],
    personnel: [
      { id: 'a1', rank: 'Sgt', name: 'Signals', posts: ['gate', 'admin'], active: true, department: 'Signals' },
      { id: 'b1', rank: 'Sgt', name: 'Transport', posts: ['gate', 'admin'], active: true, department: 'Transport' }
    ],
    statuses: [{ id: 'off', personId: 'a1', type: 'Off', from: '2026-12-01', to: '2026-12-01' }],
    settings: fast
  });
  const res = G.generate(input);
  assert(!res.warnings.some(w => w.type === 'department' && /Signals/.test(w.msg)), 'Signals had nobody available');
  assert(res.departmentReport[0].represented.some(s => s.indexOf('Transport') === 0), res.departmentReport[0].represented.join(','));
  assert.strictEqual(res.warnings.filter(w => w.level === 'error').length, 0);
}

// Round-robin: one person from each department before any department gets a second, rotating the start each day.
{
  function member(id, name, dept) { return { id, rank: 'Sgt', name, posts: ['gate', 'admin', 'csoc'], active: true, department: dept }; }
  const people = [member('a1', 'Ann', 'Alpha'), member('a2', 'Amy', 'Alpha'), member('b', 'Ben', 'Bravo'), member('c', 'Cara', 'Charlie')];
  const posts = [
    { id: 'gate', name: 'Moran Gate', slots: 2, days: ALL_DAYS, composition: ['sgt', 'sgt'] },
    { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS, composition: ['sgt'] },
    { id: 'csoc', name: 'CSOC', slots: 1, days: ALL_DAYS }
  ];
  const quiet = Object.assign({}, fast, { polishPasses: 0, polishTop: 1, noise: 0, avoidBackToBack: false });
  const day = G.generate(tiny({
    endDate: '2026-12-01', posts, personnel: people, settings: quiet
  }));
  const counts = {};
  ['gate', 'admin', 'csoc'].forEach(post => (day.assignments['2026-12-01'][post] || []).forEach(id => {
    if (!id) return;
    const dept = people.find(p => p.id === id).department;
    counts[dept] = (counts[dept] || 0) + 1;
  }));
  const nums = ['Alpha', 'Bravo', 'Charlie'].map(d => counts[d] || 0).sort((a, b) => a - b);
  assert.deepStrictEqual(nums, [1, 1, 2], 'not one-then-second: ' + JSON.stringify(counts));
  assert.strictEqual(counts.Alpha, 2, 'Alpha should take the extra on the first day');
  assert(!day.warnings.some(w => w.type === 'department' && /has 2/.test(w.msg)));

  const watch = [{ id: 'watch', name: 'Watch', slots: 1, days: ALL_DAYS, twentyFourHour: false, allowBackToBack: true }];
  const pair = [
    { id: 'a', rank: 'Sgt', name: 'Ann', posts: ['watch'], active: true, department: 'Alpha' },
    { id: 'b', rank: 'Sgt', name: 'Ben', posts: ['watch'], active: true, department: 'Bravo' }
  ];
  const two = G.generate(tiny({
    startDate: '2026-12-07', endDate: '2026-12-08', posts: watch, personnel: pair, settings: quiet
  }));
  assert.strictEqual(two.assignments['2026-12-07'].watch[0], 'a', 'day 0 should start with Alpha');
  assert.strictEqual(two.assignments['2026-12-08'].watch[0], 'b', 'day 1 should start with Bravo');
}

// No department is its own group, used only after named departments, and listed in a warning.
{
  function member(id, name, dept, posts) { return { id, rank: 'Sgt', name, posts: posts || ['gate', 'admin'], active: true, department: dept }; }
  const people = [member('a', 'Ann', 'Alpha'), member('b', 'Ben', 'Bravo'), member('u', 'Uma', '')];
  const res = G.generate(tiny({
    endDate: '2026-12-01',
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS }
    ],
    personnel: people,
    settings: Object.assign({}, fast, { polishPasses: 0, polishTop: 1, noise: 0 })
  }));
  const ids = [res.assignments['2026-12-01'].gate[0], res.assignments['2026-12-01'].admin[0]];
  assert(ids.indexOf('u') < 0, 'unassigned used before both departments');
  assert(ids.indexOf('a') >= 0 && ids.indexOf('b') >= 0);
  const listed = res.warnings.find(w => w.type === 'unassigned');
  assert(listed && /Uma/.test(listed.msg), listed && listed.msg);
  const three = G.generate(tiny({
    endDate: '2026-12-01',
    posts: [
      { id: 'gate', name: 'Moran Gate', slots: 2, days: ALL_DAYS },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL_DAYS }
    ],
    personnel: people,
    settings: Object.assign({}, fast, { polishPasses: 0, polishTop: 1, noise: 0 })
  }));
  const all = []['concat'](three.assignments['2026-12-01'].gate, three.assignments['2026-12-01'].admin);
  assert(all.indexOf('u') >= 0, 'unassigned not used after departments');
}

// Inside a department, the person with fewer recent duties is chosen.
{
  const res = G.generate(tiny({
    endDate: '2026-12-07',
    startDate: '2026-12-07',
    posts: [{ id: 'watch', name: 'Watch', slots: 1, days: ALL_DAYS, twentyFourHour: false }],
    personnel: [
      { id: 'busy', rank: 'Sgt', name: 'Busy', posts: ['watch'], active: true, department: 'Alpha' },
      { id: 'fresh', rank: 'Sgt', name: 'Fresh', posts: ['watch'], active: true, department: 'Alpha' }
    ],
    history: { '2026-12-04': { watch: ['busy'] }, '2026-12-05': { watch: ['busy'] }, '2026-12-06': { watch: ['busy'] } },
    settings: Object.assign({}, fast, { polishPasses: 0, polishTop: 1, noise: 0, avoidBackToBack: false })
  }));
  assert.strictEqual(res.assignments['2026-12-07'].watch[0], 'fresh');
}

// v1.1.0 data keeps its people, history and current roster, gains saved rosters, and blank departments.
{
  const M = require('../src/migrate');
  const old = {
    version: 1,
    personnel: [{ id: 'a', rank: 'Sgt', name: 'Alpha', posts: ['gate'] }],
    posts: [{ id: 'gate', name: 'Moran Gate', slots: 1, days: ALL_DAYS }],
    statuses: [{ id: 's', personId: 'a', type: 'Leave', from: '2026-12-01', to: '2026-12-02', note: 'keep me' }],
    history: { '2026-11-30': { gate: ['a'] } },
    lastWeekend: { fri: '2026-11-27', ids: ['a'] },
    settings: { weekendIncludesFriday: true },
    current: { start: '2026-12-01', end: '2026-12-08', seed: 3, assignments: { '2026-12-01': { gate: ['a'] } }, pins: { '2026-12-01': { gate: ['a'] } } }
  };
  const copy = JSON.parse(JSON.stringify(old));
  const migrated = M.migrate(copy);
  assert.strictEqual(migrated.personnel[0].name, 'Alpha');
  assert.strictEqual(migrated.personnel[0].department, '');
  assert.strictEqual(migrated.statuses[0].note, 'keep me');
  assert.deepStrictEqual(migrated.history['2026-11-30'].gate, ['a']);
  assert.deepStrictEqual(migrated.current.assignments['2026-12-01'].gate, ['a']);
  assert.deepStrictEqual(migrated.current.pins['2026-12-01'].gate, ['a']);
  assert.strictEqual(migrated.lastWeekend.ids[0], 'a');
  assert.strictEqual(migrated.savedRosters.length, 1);
  assert.strictEqual(migrated.savedRosters[0].start, '2026-11-30');
  const firstId = migrated.savedRosters[0].id;
  M.archiveRoster(migrated, { start: '2026-12-01', end: '2026-12-02', assignments: { '2026-12-01': { gate: ['a'] }, '2026-12-02': { gate: ['b'] } } });
  assert.strictEqual(migrated.savedRosters[0].id, firstId, 'older roster was replaced');
  assert.strictEqual(migrated.savedRosters.length, 2);
  assert.deepStrictEqual(migrated.history['2026-11-30'].gate, ['a']);
}

console.log('\nALL TESTS PASSED');
