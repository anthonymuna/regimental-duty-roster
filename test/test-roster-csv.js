/* Roster CSV import/export. Names and service numbers here are fictional. */
const assert = require('assert');
const G = require('../src/generator.js');
const C = require('../src/roster-csv.js');

const ALL = [0, 1, 2, 3, 4, 5, 6];
const posts = [
  { id: 'gate', name: 'Moran Gate', slots: 3, days: ALL.slice(), twentyFourHour: true },
  { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL.slice(), twentyFourHour: true },
  { id: 'csoc', name: 'CSOC', slots: 1, days: ALL.slice(), twentyFourHour: true },
  { id: 'dc', name: 'DC/CCTV', slots: 1, days: ALL.slice(), twentyFourHour: true },
  { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5], twentyFourHour: false }
];

function blankData(extra) {
  return Object.assign({
    personnel: [
      { id: 'ada', svc: '41001', rank: 'Sgt', name: 'Ada Okonkwo', posts: ['gate', 'admin'], active: true, department: 'Signals' },
      { id: 'ben', svc: '41002', rank: 'Sgt', name: 'Ben Adeyemi', posts: ['gate'], active: true, department: '' }
    ],
    posts: posts,
    statuses: [],
    history: {},
    savedRosters: [],
    settings: { weekendIncludesFriday: true },
    lastWeekend: { fri: null, ids: [] }
  }, extra || {});
}

const csv = [
  'date,post,service_no,rank,name',
  '2026-12-04,Moran Gate,41001,Sgt,Ada Okonkwo',
  '2026-12-04,gate,41002,Sgt,Ben Adeyemi',
  '2026-12-04, Gate ,41003,Cpl,Cara Ndlovu',
  '2026-12-04,Admin,41004,Sgt,Dan Ibekwe',
  '2026-12-04,csoc,41005,Sgt,Eve Kamau',
  '2026-12-04,DC,41002,Sgt,Ben Adeyemi',
  '2026-12-04,Moran Gate,41007,Sgt,Hana Diallo',
  '2026-12-05,Moran Gate,41001,Sgt,Ada Okonkwo',
  '2026-12-05,Forensic,41006,Sgt,Gina Mensah',
  '2026-12-06,Moran Admin Block,,Sgt,Ada Okonkwo',
  '2026-12-06,Moran Gate,41006,Sgt,Gina Mensah',
  '2026-12-06,DC/CCTV,41002,Sgt,Ben Adeyemi'
].join('\n');

const badHeader = C.prepareImport('Date,Post,service_no,rank,name\n2026-12-04,Gate,1,Sgt,Ada Okonkwo\n', blankData(), { ranks: G.RANKS });
assert.strictEqual(badHeader.ok, false);
assert.ok(/exactly date,post,service_no,rank,name/.test(badHeader.errors[0]));

const badRow = C.prepareImport('date,post,service_no,rank,name\n2026-02-31,Gate,1,Sgt,Ada Okonkwo\nnope,Kitchen,1,Sgt,Ada Okonkwo\n', blankData(), { ranks: G.RANKS });
assert.strictEqual(badRow.ok, false);
assert.ok(badRow.errors.some(m => /YYYY-MM-DD/.test(m)));

const data = blankData();
const preview = C.prepareImport('\uFEFF' + csv, data, { ranks: G.RANKS });
assert.strictEqual(preview.ok, true, JSON.stringify(preview.errors));
assert.strictEqual(preview.start, '2026-12-04');
assert.strictEqual(preview.end, '2026-12-06');
assert.deepStrictEqual(preview.assignments['2026-12-04'].gate, ['ada', 'ben', 'pending:svc:41003', 'pending:svc:41007']);
assert.deepStrictEqual(preview.assignments['2026-12-04'].dc, ['ben']);
assert.strictEqual(preview.assignments['2026-12-06'].admin[0], 'ada', 'blank service number matches rank and name');
assert.ok(preview.unknown.some(p => p.svc === '41005' && p.posts.indexOf('csoc') >= 0 && p.name === 'Eve Kamau'));
assert.ok(preview.unknown.some(p => p.name === 'Gina Mensah' && p.posts.indexOf('forensic') >= 0 && p.posts.indexOf('gate') >= 0));
assert.ok(preview.warnings.some(w => w.type === 'double' && w.personId === 'ben'));
assert.ok(preview.warnings.some(w => w.type === 'rest24' && w.personId === 'ada' && w.date === '2026-12-05'));
assert.ok(preview.warnings.some(w => w.type === 'rest24' && w.personId === 'ada' && w.date === '2026-12-06'));
assert.ok(preview.warnings.some(w => w.type === 'inactive' && /Gina Mensah/.test(w.msg) && w.date === '2026-12-05'));
assert.ok(preview.warnings.some(w => w.type === 'slots' && w.postId === 'gate'));
assert.ok(preview.warnings.some(w => w.type === 'ineligible' && w.personId === 'ben' && w.postId === 'dc'));
assert.ok(!preview.warnings.some(w => w.type === 'rest24' && /Gina Mensah/.test(w.msg)), 'Forensic may be followed by Gate');

const clash = C.prepareImport('date,post,service_no,rank,name\n2026-12-04,Gate,41999,Sgt,Ada Okonkwo\n', blankData(), { ranks: G.RANKS });
assert.strictEqual(clash.ok, true);
assert.strictEqual(clash.assignments['2026-12-04'].gate[0], 'pending:svc:41999');

let n = 0;
const committed = C.commitImport(data, preview, { idFactory: () => 'new' + (++n), rosterId: 'imported-week', savedAt: '2026-12-06T12:00:00.000Z' });
assert.strictEqual(committed.ok, true);
assert.strictEqual(committed.added.length, 5);
assert.ok(committed.added.every(p => p.department === '' && p.active === true));
assert.ok(!JSON.stringify(data.history).includes('pending:'));
assert.ok(data.history['2026-12-04'].gate.indexOf('ada') >= 0);
assert.strictEqual(data.history['2026-12-06'].admin[0], 'ada');
assert.strictEqual(committed.roster.source, 'import');
assert.strictEqual(committed.roster.start, '2026-12-04');
assert.strictEqual(committed.roster.end, '2026-12-06');
assert.strictEqual(data.lastWeekend.fri, '2026-12-04');
assert.ok(data.lastWeekend.ids.indexOf('ada') >= 0);
assert.ok(data.lastWeekend.ids.indexOf('ben') >= 0);
assert.strictEqual(committed.nextStart, '2026-12-07');
assert.strictEqual(C.nextStart(data), '2026-12-07');

const again = C.toCsv(committed.roster.assignments, data.personnel, posts);
const round = C.prepareImport(again, data, { ranks: G.RANKS });
assert.strictEqual(round.ok, true);
assert.strictEqual(round.unknown.length, 0);
assert.deepStrictEqual(round.assignments['2026-12-04'].gate, data.history['2026-12-04'].gate);
assert.deepStrictEqual(round.assignments['2026-12-06'].admin, ['ada']);
assert.ok(again.startsWith('date,post,service_no,rank,name\r\n'));

const quoted = C.prepareImport('date,post,service_no,rank,name\n2026-12-08,"Moran Gate",41008,Cpl,"Diallo, Hana"\n', blankData(), { ranks: G.RANKS });
assert.strictEqual(quoted.ok, true);
assert.strictEqual(quoted.unknown[0].name, 'Diallo, Hana');
const quotedOut = C.toCsv({ '2026-12-08': { gate: ['pending:svc:41008'] } }, [{ id: 'pending:svc:41008', svc: '41008', rank: 'Cpl', name: 'Diallo, Hana' }], posts);
assert.ok(quotedOut.indexOf('"Diallo, Hana"') >= 0);

// A later saved week loses only the imported dates, and those dates drive rest and the 14-day count.
const book = blankData();
book.history = {
  '2026-12-04': { gate: ['ada'] },
  '2026-12-07': { admin: ['ben'] },
  '2026-12-08': { gate: ['ada'] }
};
book.savedRosters = [{
  id: 'old-week', start: '2026-12-04', end: '2026-12-08', savedAt: '2026-12-01T00:00:00.000Z', source: 'generated',
  assignments: JSON.parse(JSON.stringify(book.history))
}];
const replaced = C.commitImport(book, C.prepareImport(csv, book, { ranks: G.RANKS }), { idFactory: () => 'new' + (++n), rosterId: 'imported-week' });
assert.strictEqual(replaced.ok, true);
assert.ok(replaced.overlapDates.indexOf('2026-12-04') >= 0);
const old = book.savedRosters.find(r => r.id === 'old-week');
assert.ok(old, 'dates after the import stay in the earlier roster');
assert.strictEqual(old.start, '2026-12-07');
assert.strictEqual(old.end, '2026-12-08');
assert.ok(!old.assignments['2026-12-04']);
assert.deepStrictEqual(book.history['2026-12-08'].gate, ['ada']);
assert.ok(book.history['2026-12-04'].gate.indexOf('ada') >= 0);
assert.notStrictEqual(book.history['2026-12-04'].gate.length, 1);
assert.strictEqual(C.nextStart(book), '2026-12-09');

const fresh = blankData();
C.commitImport(fresh, C.prepareImport(csv, fresh, { ranks: G.RANKS }), { idFactory: () => 'new' + (++n) });
const blocked = G.validate({
  personnel: fresh.personnel, posts: posts, statuses: [], history: fresh.history,
  lastWeekend: fresh.lastWeekend, settings: { weekendIncludesFriday: true, historyWindowDays: 14 },
  startDate: '2026-12-07', endDate: '2026-12-07'
}, { '2026-12-07': { gate: ['ada', null, null] } });
assert.ok(blocked.warnings.some(w => w.type === 'rest24' && w.personId === 'ada'));
const counted = G.validate({
  personnel: fresh.personnel, posts: posts, statuses: [], history: fresh.history,
  lastWeekend: fresh.lastWeekend, settings: { weekendIncludesFriday: true, historyWindowDays: 14 },
  startDate: '2026-12-07', endDate: '2026-12-07'
}, { '2026-12-07': { gate: [null, null, null] } });
assert.ok(counted.priorCount.ada >= 2, 'imported duties count in the 14-day balance');
assert.ok(counted.priorCount.ben >= 2);

const skipped = blankData();
const noNew = C.commitImport(skipped, C.prepareImport(csv, skipped, { ranks: G.RANKS }), { addUnknown: false });
assert.strictEqual(noNew.ok, true);
assert.deepStrictEqual(skipped.history['2026-12-04'].gate, ['ada', 'ben']);
assert.ok(!skipped.history['2026-12-05'].forensic);

console.log('roster csv checks passed');
