/* Pure update checks: semver and which GitHub asset to install. No network. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosterUpdateCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LATEST_URL = 'https://api.github.com/repos/anthonymuna/regimental-duty-roster/releases/latest';
  const CHECK_FAILED = 'could not check for updates';

  function parseSemver(v) {
    const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  // -1 if a is older than b, 0 if equal, 1 if a is newer. null if either is not semver.
  function compareSemver(a, b) {
    const pa = parseSemver(a), pb = parseSemver(b);
    if (!pa || !pb) return null;
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
    return 0;
  }

  function selectZipAsset(assets) {
    const list = assets || [];
    return list.find(a => /win32-x64\.zip$/i.test(a && a.name || ''))
      || list.find(a => /win32-x64/i.test(a && a.name || '') && /\.zip$/i.test(a.name || ''))
      || null;
  }

  return { LATEST_URL, CHECK_FAILED, parseSemver, compareSemver, selectZipAsset };
});
