/* Seed data: Anthony's current personnel, posts and last-weekend history (Nov 2026). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterSeed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  function create() {
    const posts = [
      { id: 'gate', name: 'Moran Gate', slots: 3, days: ALL.slice(), allowBackToBack: false, twentyFourHour: true, composition: ['sgt', 'sgt', 'cpl'] },
      { id: 'admin', name: 'Moran Admin Block', slots: 1, days: ALL.slice(), allowBackToBack: false, twentyFourHour: true, composition: ['sgt'] },
      { id: 'csoc', name: 'CSOC', slots: 1, days: ALL.slice(), allowBackToBack: false, twentyFourHour: true, composition: [] },
      { id: 'dc', name: 'DC/CCTV', slots: 1, days: ALL.slice(), allowBackToBack: false, twentyFourHour: true, composition: [] },
      { id: 'forensic', name: 'Forensic', slots: 1, days: [1, 2, 3, 4, 5], allowBackToBack: false, twentyFourHour: false, composition: [] }
    ];
    // [id, svc, rank, name, posts, active]
    const G = 'gate', A = 'admin', C = 'csoc', D = 'dc', F = 'forensic';
    const rows = [
      ['mumo', '', 'Sgt', 'Mumo', [G, A, F]],
      ['mwakio', '161879', 'Sgt', 'Mwakio', [G, A, C]],
      ['murimi', '90528', 'Sgt', 'Murimi', [G, A, D]],
      ['miano', '35447', 'Sgt', 'Miano', [G, A, D]],
      ['muna', '163049', 'Sgt', 'Muna', [G, A, C]],
      ['mbugua', '161726', 'Sgt', 'Mbugua', [G, A]],
      ['mutugi', '83296', 'Sgt', 'Mutugi', [G, A, F]],
      ['chemrot', '161751', 'Sgt', 'Chemrot', [G, A, F]],
      ['njogu', '161629', 'Sgt', 'Njogu', [G, A, D]],
      ['kipruto', '163037', 'Sgt', 'Kipruto', [G, A]],
      ['kirui', '', 'Sgt', 'Kirui', [G, A]],
      ['sang', '', 'Sgt', 'Sang', [G, A, C]],
      ['bakari', '163056', 'Sgt', 'Bakari', [G, A, D]],
      ['omondi', '', 'SSgt', 'Omondi', [C]],
      ['kalawa', '', 'SSgt', 'Kalawa', [D]],
      ['ndungu', '74918', 'Sgt', 'Ndungu', [G, A], false],
      ['langat', '136095', 'Sgt', 'Langat', [G, A], false],
      ['kenya', '113211', 'Cpl', 'Kenya', [G]],
      ['luyai', '113363', 'Cpl', 'Luyai', [G]],
      ['ndegwa', '153985', 'Cpl', 'Ndegwa', [G, F]],
      ['odep', '151174', 'Cpl', 'Odep', [G, C]],
      ['mutunga', '136652', 'Cpl', 'Mutunga', [G, F]],
      ['matheka', '83313', 'Cpl', 'Matheka', [G]],
      ['mwangi', '156641', 'L/Cpl', 'Mwangi', [G, C]],
      ['kibinge', '161840', 'Spte', 'Kibinge', [F]]
    ];
    const personnel = rows.map(r => ({ id: r[0], svc: r[1], rank: r[2], name: r[3], posts: r[4], active: r[5] !== false }));
    const statuses = [
      { id: 's1', personId: 'kirui', type: 'Off', from: '2026-11-30', to: '2026-12-06', note: 'Off this week' },
      { id: 's2', personId: 'luyai', type: 'Off', from: '2026-12-03', to: '2026-12-04', note: 'Thu & Fri off' }
    ];
    // Duty actually done on Mon 30/11/26 (day before the first generated roster). These are 24-hour posts, so those people are off on Tue 01/12.
    const history = {
      '2026-11-30': { gate: ['ndungu', 'ndegwa', 'odep'], admin: ['mbugua'], csoc: ['muna'], dc: ['murimi'] }
    };
    // Worked last weekend Fri 27 - Sun 29 Nov 2026 (Sat/Sun list + Fri: Mwangi, Mutugi, Langat)
    const lastWeekend = { fri: '2026-11-27', ids: ['njogu', 'chemrot', 'luyai', 'ndungu', 'mutunga', 'kenya', 'miano', 'kipruto', 'omondi', 'odep', 'bakari', 'mwangi', 'mutugi', 'langat'] };
    return {
      version: 1,
      personnel, posts, statuses, history, lastWeekend,
      settings: { weekendIncludesFriday: true, avoidBackToBack: true },
      current: {
        start: '2026-12-01', end: '2026-12-08', seed: 1, assignments: {},
        // Picks already agreed: Tue 01/12 in full, plus the DC/CCTV and Forensic lists
        pins: {
          '2026-12-01': { gate: ['mumo', 'chemrot', 'matheka'], admin: ['mutugi'], csoc: ['mwakio'], dc: ['njogu'], forensic: ['kibinge'] },
          '2026-12-02': { dc: ['bakari'], forensic: ['mutunga'] },
          '2026-12-03': { dc: ['kalawa'], forensic: ['mumo'] },
          '2026-12-04': { dc: ['bakari'], forensic: ['ndegwa'] },
          '2026-12-05': { dc: ['murimi'] },
          '2026-12-06': { dc: ['njogu'] },
          '2026-12-07': { dc: ['kalawa'], forensic: ['mutugi'] },
          '2026-12-08': { dc: ['bakari'], forensic: ['chemrot'] }
        }
      }
    };
  }
  return { create };
});
