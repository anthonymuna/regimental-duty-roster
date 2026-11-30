/* Keeps v1.1.0 data files usable and stores each roster without dropping older ones. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterMigrate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function addDays(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function sameAssignments(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function dayHasDuty(day) {
    return !!day && typeof day === 'object' && Object.keys(day).some(k => (day[k] || []).some(Boolean));
  }

  // Old installs stored one day-map. Consecutive days become one previous roster.
  function rostersFromHistory(history) {
    const dates = Object.keys(history || {}).filter(d => dayHasDuty(history[d])).sort();
    const groups = [];
    dates.forEach(d => {
      const last = groups[groups.length - 1];
      if (last && addDays(last.end, 1) === d) { last.end = d; last.dates.push(d); }
      else groups.push({ start: d, end: d, dates: [d] });
    });
    return groups.map(g => ({
      id: 'migrated-' + g.start + '_' + g.end,
      start: g.start,
      end: g.end,
      savedAt: null,
      source: 'migrated',
      assignments: Object.fromEntries(g.dates.map(d => [d, clone(history[d])]))
    }));
  }

  function migrate(data) {
    if (!data || typeof data !== 'object') return data;
    if (!data.history || typeof data.history !== 'object' || Array.isArray(data.history)) data.history = {};
    if (Array.isArray(data.personnel)) data.personnel.forEach(p => { if (p && p.department == null) p.department = ''; });
    if (!Array.isArray(data.savedRosters)) data.savedRosters = rostersFromHistory(data.history);
    data.savedRosters.forEach(r => {
      if (!r || typeof r !== 'object') return;
      if (!r.id) r.id = 'roster-' + (r.start || '') + '_' + (r.end || '');
      if (!r.assignments || typeof r.assignments !== 'object') r.assignments = {};
    });
    data.savedRosters = data.savedRosters.filter(r => r && r.assignments);
    if (!data.lastWeekend || typeof data.lastWeekend !== 'object') data.lastWeekend = { fri: null, ids: [] };
    if (!Array.isArray(data.lastWeekend.ids)) data.lastWeekend.ids = [];
    if (!data.current || typeof data.current !== 'object') data.current = {};
    if (!data.settings || typeof data.settings !== 'object') data.settings = {};
    data.version = Math.max(Number(data.version) || 1, 2);
    return data;
  }

  // Appends a roster. An identical copy is not added twice. Older snapshots stay.
  // The day map used for rules is updated to these dates; that does not remove snapshots.
  function archiveRoster(data, roster) {
    migrate(data);
    const assignments = clone(roster.assignments || {});
    const start = roster.start;
    const end = roster.end;
    const exists = data.savedRosters.some(r => r.start === start && r.end === end && sameAssignments(r.assignments, assignments));
    if (!exists) {
      data.savedRosters.push({
        id: roster.id || ('roster-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
        start: start,
        end: end,
        savedAt: roster.savedAt || new Date().toISOString(),
        assignments: assignments
      });
    }
    Object.keys(assignments).forEach(d => { data.history[d] = clone(assignments[d]); });
    return { archived: !exists, kept: data.savedRosters.length };
  }

  return { migrate, archiveRoster, rostersFromHistory };
});
