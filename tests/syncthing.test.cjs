// Run with node --test tests/syncthing.test.cjs. Needs sh and sed.
// Checks the Syncthing catalog entry, and runs the config edits its install script makes on a
// config shaped like the one `syncthing generate` writes (Syncthing 2.1).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const catalog = JSON.parse(fs.readFileSync('app/src/main/assets/apps.json', 'utf8'));
const app = catalog.find(a => a.id === 'syncthing');

const GENERATED = `<configuration version="51">
    <device id="LH3OVAJ-SJJUKAK-HLMVPWD-UAJ6GRX-S4SQYQR-2JZMKGB-YBGCRQO-7UDULQJ" name="localhost" compression="metadata" introducer="false">
        <address>dynamic</address>
    </device>
    <gui enabled="true" tls="false" sendBasicAuthPrompt="false">
        <address>127.0.0.1:8384</address>
        <user>admin</user>
    </gui>
    <options>
        <startBrowser>true</startBrowser>
        <urAccepted>0</urAccepted>
        <crashReportingEnabled>true</crashReportingEnabled>
    </options>
    <defaults>
        <folder id="" label="" path="" type="sendreceive" rescanIntervalS="3600" fsWatcherEnabled="true" ignorePerms="false" autoNormalize="true">
            <device id="LH3OVAJ-SJJUKAK-HLMVPWD-UAJ6GRX-S4SQYQR-2JZMKGB-YBGCRQO-7UDULQJ" introducedBy=""></device>
        </folder>
        <device id="" name="" compression="metadata" introducer="false">
            <address>dynamic</address>
        </device>
    </defaults>
</configuration>
`;

test('the catalog entry runs Syncthing through its launcher and shares the media library', () => {
  assert.ok(app, 'syncthing is in the catalog');
  assert.equal(app.port, 8384);
  assert.deepEqual(app.run, ['/usr/local/bin/homedroid-syncthing']);
  assert.equal(app.storage.shared, 'Media');
  assert.deepEqual(app.data, ['/var/lib/syncthing']);
  // Homedroid's supervisor restarts it, so Syncthing's own monitor process is skipped.
  assert.match(app.install, /STMONITORED=1 exec syncthing serve --home=\/var\/lib\/syncthing --no-browser --no-restart --no-upgrade/);
});

test('the module card finds the first password in the launcher output', () => {
  const echo = app.install.match(/echo "(Web UI login: admin \/ )\$\(cat "\$pw"\)"/);
  assert.ok(echo, 'the launcher prints the login');
  const m = `${echo[1]}0123456789abcdef01`.match(new RegExp(app.notice.pattern));
  assert.equal(m?.[1], '0123456789abcdef01');
  assert.match(app.notice.text, /\$1/);
});

test('the first-install config edits apply to a generated config', () => {
  const sed = app.install.match(/ {2}sed -i \\\n([\s\S]*?)\n {4}\/var\/lib\/syncthing\/config\.xml/);
  assert.ok(sed, 'the install script edits the config with sed');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syncthing-'));
  const file = path.join(dir, 'config.xml');
  fs.writeFileSync(file, GENERATED);
  try {
    // Without -i, which GNU/BusyBox and BSD sed spell differently.
    execFileSync('sh', ['-c', `sed \\\n${sed[1]}\n    "$1" > "$1.new" && mv "$1.new" "$1"`, 'sh', file]);
    const out = fs.readFileSync(file, 'utf8');
    assert.match(out, /<device id="LH3OVAJ[^"]*" name="Homedroid"/, 'the phone is named Homedroid');
    assert.match(out, /<address>0\.0\.0\.0:8384<\/address>/, 'the web UI is reachable from the network');
    assert.match(out, /<startBrowser>false<\/startBrowser>/);
    assert.match(out, /<urAccepted>-1<\/urAccepted>/, 'usage reporting is declined');
    assert.match(out, /<crashReportingEnabled>false<\/crashReportingEnabled>/, 'crash reporting is off');
    assert.match(out, /<folder id="" label="" path="\/media\/Backup"[^>]*ignorePerms="true"/, 'new folders go to /media/Backup');
    assert.match(out, /<device id="" name="" compression/, 'the device template in <defaults> keeps its empty name');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
