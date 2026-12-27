import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { forwardVersion } from '../scripts/npm-releases.mjs';
import { updatePackagePins, updatePackages } from '../scripts/update-npm.mjs';

test('stable npm pins advance numerically and survive dist-tag rollbacks', () => {
  for (const [from, latest, wanted] of [['1.2.9', '1.2.10', '1.2.10'], ['1.12.0', '1.9.10', '1.12.0'], ['4.5.6', '5.0.0', '5.0.0']]) {
    assert.equal(forwardVersion('pkg', from, latest), wanted);
  }
  assert.throws(() => forwardVersion('pkg', '1.0.0', '2.0.0-beta.1'), /stable release/);
});

test('updates the direct package in place and preserves its licence for distribution', () => {
  const manifest = { dependencies: { runtime: '1.0.0' }, devDependencies: { tool: '2.0.0' } };
  const lock = { packages: { 'node_modules/tool': { version: '2.0.0', license: 'MIT' } } };
  const releases = { tool: { version: '2.1.0', license: 'MIT' } };
  assert.deepEqual(updatePackagePins(manifest, lock, releases), { dependencies: manifest.dependencies, devDependencies: { tool: '2.1.0' } });
  assert.deepEqual(updatePackagePins(manifest, lock, { tool: { version: '1.99.9' } }), manifest);
  assert.throws(() => updatePackagePins(manifest, lock, { tool: { version: '2.1.0', license: 'other' } }), /licence change/);
});

test('skips only the Playwright Chromium regression and admits its next stable release', () => {
  const manifest = { devDependencies: { playwright: '1.65.0', other: '1.65.0' } };
  const pin = { version: '1.65.0', license: 'Apache-2.0' };
  const lock = { packages: { 'node_modules/playwright': pin, 'node_modules/other': pin } };
  const blocked = { version: '1.65.1', license: pin.license };
  assert.deepEqual(updatePackagePins(manifest, lock, { playwright: blocked }), manifest);
  assert.deepEqual(updatePackagePins(manifest, lock, { playwright: blocked, other: blocked }).devDependencies,
    { playwright: '1.65.0', other: '1.65.1' });
  assert.equal(updatePackagePins(manifest, lock, { playwright: { ...blocked, version: '1.65.2' } }).devDependencies.playwright, '1.65.2');
});

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'playground-npm-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const worker = 'services/network-worker';
  const read = async file => JSON.parse(await readFile(path.join(root, file)));
  const pin = (name, version) => ({ license: 'MIT', version, integrity: `${name}-${version}` });
  const lockFor = manifest => {
    const packages = { '': manifest };
    for (const [name, version] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
      packages[`node_modules/${name}`] = pin(name, version);
    }
    return { packages };
  };
  const seed = async (dir, manifest) => {
    await mkdir(path.join(root, dir), { recursive: true });
    await writeFile(path.join(root, dir, 'package.json'), JSON.stringify(manifest));
    await writeFile(path.join(root, dir, 'package-lock.json'), JSON.stringify(lockFor(manifest)));
  };
  await seed('.', {
    dependencies: {
      fflate: '1.0.0', 'postal-mime': '1.0.0', 'php-parser': '1.0.0',
      'vscode-html-languageservice': '1.0.0', 'vscode-languageserver-textdocument': '1.0.0',
      '@codingame/monaco-vscode-api': '41.0.0',
    },
    devDependencies: { esbuild: '1.0.0', playwright: '1.0.0' },
  });
  await seed(worker, { devDependencies: { wrangler: '1.0.0', miniflare: '1.0.0' } });
  const failures = [];
  const onFailure = (label, error) => failures.push([label, error.message]);
  const getMetadata = url => {
    const name = new URL(url).pathname.split('/')[1];
    if (name === 'postal-mime' || name === 'php-parser') throw new Error('registry unavailable');
    const { version, license, integrity } = pin(name, '1.1.0');
    return { version, license: name === 'wrangler' ? 'other' : license, dist: { integrity } };
  };
  return { root, worker, read, lockFor, failures, getMetadata, onFailure };
}

test('npm isolates registry and licence failures while resolving each healthy batch once', async t => {
  const { root, worker, read, lockFor, failures, getMetadata, onFailure } = await fixture(t);
  const original = await read('package-lock.json');
  let builds = 0;
  const resolveLock = manifest => { builds++; return lockFor(manifest); };
  await assert.rejects(updatePackages({ root, getMetadata, resolveLock }), /registry unavailable/);
  assert.deepEqual(await read('package-lock.json'), original);
  await updatePackages({ root, getMetadata, resolveLock, onFailure });
  assert.equal(builds, 2);
  assert.deepEqual(failures.map(([name]) => name), ['npm/postal-mime', 'npm/php-parser', 'npm/wrangler']);
  assert.deepEqual((await read('package.json')).dependencies, {
    fflate: '1.1.0', 'postal-mime': '1.0.0', 'php-parser': '1.0.0',
    'vscode-html-languageservice': '1.1.0', 'vscode-languageserver-textdocument': '1.1.0',
    '@codingame/monaco-vscode-api': '41.0.0',
  });
  assert.deepEqual((await read(`${worker}/package.json`)).devDependencies, { wrangler: '1.0.0', miniflare: '1.1.0' });
  for (const dir of ['.', worker]) assert.deepEqual(await read(`${dir}/package-lock.json`), lockFor(await read(`${dir}/package.json`)));
});

test('a rejected npm lock is retried one update at a time without carrying over invalid entries', async t => {
  const { root, read, lockFor, failures, getMetadata, onFailure } = await fixture(t);
  const resolveLock = manifest => {
    const lock = lockFor(manifest);
    if (manifest.devDependencies.esbuild === '1.1.0') lock.packages['node_modules/esbuild'].integrity = 'incorrect';
    if (manifest.dependencies?.['vscode-html-languageservice'] === '1.1.0') lock.packages['node_modules/jschardet'] = { version: 'unexpected' };
    return lock;
  };
  await updatePackages({ root, getMetadata, resolveLock, onFailure });
  assert.ok(failures.some(([name, message]) => name === 'npm/esbuild' && /integrity mismatch/.test(message)));
  assert.ok(failures.some(([name, message]) => name === 'npm/vscode-html-languageservice' && /jschardet/.test(message)));
  const result = await read('package.json');
  assert.equal(result.dependencies.fflate, '1.1.0');
  assert.equal(result.dependencies['vscode-html-languageservice'], '1.0.0');
  assert.equal(result.dependencies['vscode-languageserver-textdocument'], '1.1.0');
  assert.deepEqual(result.devDependencies, { esbuild: '1.0.0', playwright: '1.1.0' });
  assert.deepEqual(await read('package-lock.json'), lockFor(result));
});
