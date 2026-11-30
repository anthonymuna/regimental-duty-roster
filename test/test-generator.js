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
  assert.strictEqual(errors.length, 0, 'validate reported hard errors');
  // determinism
  const again = G.generate(input);
  assert.deepStrictEqual(again.assignments, res.assignments, 'not deterministic');
  return res;
}

const data = Seed.create();
const r1 = run('Auto-generate, no pins', data);
assert.strictEqual(r1.warnings.filter(w => w.type === 'unfilled').length, 0, 'unfilled slots');
// Weekend has 10 non-DC slots but only 8 people who did NOT work last weekend, so a couple of
// Sat+Sun back-to-backs are the expected trade-off (soft rule) - none should occur on weekdays.
r1.warnings.filter(w => w.type === 'backtoback').forEach(w => assert([0].includes(G.dow(w.date)), 'weekday back-to-back: ' + w.msg));
assert.strictEqual(r1.weekendReport[0].notGiven.length, 0, 'someone lost Sat-Sun off');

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
console.log('\nALL TESTS PASSED');
