// Tests of the survival backup script (exporter-sauvegarde-complete.sh, at the repository root):
// node --test tests/sauvegarde-complete.js
// Runs the real script against the real repository (git archive has no side effect), with a fake data folder
// to check what is picked up (relief, offline map tiles) and what never is (database, settings).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', '..', 'exporter-sauvegarde-complete.sh');
const dispo = fs.existsSync(SCRIPT) && process.platform !== 'win32';

function dossierTemp(prefixe) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefixe));
}

// Fake data folder: relief, high points, offline map tiles (must be picked up) + database and settings (never)
function donneesFactices() {
  const d = dossierTemp('survie-donnees-');
  for (const f of ['mnt.bin', 'mnt.json', 'sommets-osm.json', 'mnt-25.bin', 'sommets-osm-25.json',
    'acces-sommets.json', 'realisme.json', 'relief-monde-5m.bin', 'relief-monde-5m.json', 'relief-public.json', 'communes-sommets.json']) {
    fs.writeFileSync(path.join(d, f), 'x');
  }
  fs.mkdirSync(path.join(d, 'fonds'));
  fs.writeFileSync(path.join(d, 'fonds', 'fond.pmtiles'), 'x');
  fs.writeFileSync(path.join(d, 'fonds', 'fond.json'), '{}');
  // Must never end up in the survival archive (accounts, secrets, database)
  for (const f of ['carte-live.db', 'reglages.json', 'secret-session.txt', 'equipes.json']) {
    fs.writeFileSync(path.join(d, f), 'x');
  }
  return d;
}

function lancer(args) {
  return spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', timeout: 60000 });
}

function contenuArchive(dossierSortie, motif) {
  const fichiers = fs.readdirSync(dossierSortie).filter((f) => f.startsWith('sauvegarde-survie-'));
  assert.equal(fichiers.length, 1, `expected a single archive in ${dossierSortie}, found: ${fichiers.join(', ')}`);
  const archive = path.join(dossierSortie, fichiers[0]);
  const r = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const noms = r.stdout.split('\n').filter(Boolean);
  if (motif) assert.ok(noms.some((n) => motif.test(n)), `expected a file matching ${motif} among: ${noms.join(', ')}`);
  return noms;
}

test('without --donnees nor a container: archive with the code only (no relief, no error)', { skip: !dispo && 'script missing' }, () => {
  const sortie = dossierTemp('survie-sortie-');
  const r = lancer(['--sortie', sortie, '--conteneur', 'this-container-does-not-exist']);
  assert.equal(r.status, 0, r.stderr);
  const noms = contenuArchive(sortie);
  assert.ok(noms.includes('./code-source.tar.gz'));
  assert.ok(noms.includes('./READ-ME.txt'));
  assert.ok(!noms.some((n) => n.includes('relief-et-fonds')));
});

test('--donnees: picks up relief, high points and offline map tiles, never the database or settings', { skip: !dispo && 'script missing' }, () => {
  const donnees = donneesFactices();
  const sortie = dossierTemp('survie-sortie-');
  const r = lancer(['--donnees', donnees, '--sortie', sortie]);
  assert.equal(r.status, 0, r.stderr);
  const noms = contenuArchive(sortie);
  for (const attendu of ['mnt.bin', 'mnt-25.bin', 'sommets-osm.json', 'realisme.json', 'relief-monde-5m.bin',
    'relief-public.json', 'communes-sommets.json', 'fonds/fond.pmtiles']) {
    assert.ok(noms.includes(`./relief-et-fonds/${attendu}`), `${attendu} missing from the archive: ${noms.join(', ')}`);
  }
  for (const interdit of ['carte-live.db', 'reglages.json', 'secret-session.txt', 'equipes.json']) {
    assert.ok(!noms.some((n) => n.endsWith(interdit)), `${interdit} must never be picked up: ${noms.join(', ')}`);
  }
  assert.ok(noms.includes('./code-source.tar.gz'));
});

test('--sans-relief: ignores the data folder even when given', { skip: !dispo && 'script missing' }, () => {
  const donnees = donneesFactices();
  const sortie = dossierTemp('survie-sortie-');
  const r = lancer(['--sans-relief', '--donnees', donnees, '--sortie', sortie]);
  assert.equal(r.status, 0, r.stderr);
  const noms = contenuArchive(sortie);
  assert.ok(!noms.some((n) => n.includes('relief-et-fonds')));
});

test('--donnees on a missing folder: fails cleanly (no half-written archive)', { skip: !dispo && 'script missing' }, () => {
  const sortie = dossierTemp('survie-sortie-');
  const r = lancer(['--donnees', path.join(sortie, 'does-not-exist'), '--sortie', sortie]);
  assert.notEqual(r.status, 0);
  assert.ok(/not found/.test(r.stderr));
  assert.deepEqual(fs.readdirSync(sortie).filter((f) => f.startsWith('sauvegarde-survie-')), []);
});

test('--ref on an unknown git reference: fails cleanly', { skip: !dispo && 'script missing' }, () => {
  const sortie = dossierTemp('survie-sortie-');
  const r = lancer(['--ref', 'this-reference-does-not-exist', '--sortie', sortie]);
  assert.notEqual(r.status, 0);
  assert.ok(/unknown git reference/.test(r.stderr));
});

test('unknown option: fails cleanly with a useful message', { skip: !dispo && 'script missing' }, () => {
  const r = lancer(['--unknown-option']);
  assert.notEqual(r.status, 0);
  assert.ok(/Unknown option/.test(r.stderr));
});

test('--help: prints the help without producing anything', { skip: !dispo && 'script missing' }, () => {
  const r = lancer(['--help']);
  assert.equal(r.status, 0);
  assert.ok(/Usage/.test(r.stdout));
});
