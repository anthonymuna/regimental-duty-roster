const assert = require('assert');
const U = require('../src/update-core');

assert.strictEqual(U.LATEST_URL, 'https://api.github.com/repos/anthonymuna/regimental-duty-roster/releases/latest');
assert.strictEqual(U.compareSemver('1.1.0', 'v1.2.0'), -1);
assert.strictEqual(U.compareSemver('v1.2.0', '1.2.0'), 0);
assert.strictEqual(U.compareSemver('1.2.1', '1.2.0'), 1);
assert.strictEqual(U.compareSemver('1.10.0', '1.9.9'), 1);
assert.strictEqual(U.compareSemver('nope', '1.0.0'), null);

const asset = U.selectZipAsset([
  { name: 'RegimentalDutyRoster-1.2.0-portable.exe', browser_download_url: 'https://example.test/exe' },
  { name: 'RegimentalDutyRoster-1.2.0-win32-x64.zip', browser_download_url: 'https://example.test/zip' }
]);
assert.strictEqual(asset.name, 'RegimentalDutyRoster-1.2.0-win32-x64.zip');
assert.strictEqual(U.selectZipAsset([{ name: 'notes.txt' }]), null);
assert.strictEqual(U.CHECK_FAILED, 'could not check for updates');

console.log('update checks passed');
