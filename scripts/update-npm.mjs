import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forwardVersion, metadata, registryEntry } from './npm-releases.mjs';
import { reportFailure } from './update-report.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const groups = [
  { directory: '.', packages: [
    'fflate', 'postal-mime', 'esbuild', 'playwright',
    'php-parser', 'vscode-html-languageservice', 'vscode-languageserver-textdocument',
  ] },
  { directory: 'services/network-worker', packages: ['wrangler', 'miniflare'] },
];

export function updatePackagePins(manifest, lock, releases) {
  const next = structuredClone(manifest);
  for (const [name, release] of Object.entries(releases)) {
    const pins = name in (next.dependencies || {}) ? next.dependencies : next.devDependencies;
    assert.ok(pins && Object.hasOwn(pins, name), `Missing direct dependency ${name}`);
    const installed = lock.packages[`node_modules/${name}`];
    assert.equal(installed?.version, pins[name], `Inconsistent ${name} lock`);
    // Chromium 159 in Playwright 1.65.1 crashed the hosted UI and PHP runtime jobs on PR #29.
    if (name === 'playwright' && release.version === '1.65.1') continue;
    const version = forwardVersion(name, pins[name], release.version);
    if (version !== pins[name]) {
      assert.equal(release.license, installed.license, `Review licence change for ${name}`);
      pins[name] = version;
    }
  }
  return next;
}

async function buildLock(manifest, lock) {
  const staged = await mkdtemp(path.join(os.tmpdir(), 'playground-npm-'));
  try {
    await writeFile(path.join(staged, 'package.json'), json(manifest));
    await writeFile(path.join(staged, 'package-lock.json'), json(lock));
    execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: staged, stdio: 'inherit' });
    return JSON.parse(await readFile(path.join(staged, 'package-lock.json')));
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export async function updatePackages({ root = project, getMetadata = metadata, resolveLock = buildLock, onFailure } = {}) {
  const changes = new Map();
  for (const { directory, packages } of groups) {
    const base = path.join(root, directory);
    const manifestFile = path.join(base, 'package.json');
    const lockFile = path.join(base, 'package-lock.json');
    const manifest = JSON.parse(await readFile(manifestFile));
    const lock = JSON.parse(await readFile(lockFile));
    const pending = (await Promise.all(packages.map(async name => {
      try {
        const release = await getMetadata(registryEntry(name, 'latest'));
        const next = updatePackagePins(manifest, lock, { [name]: release });
        const installed = lock.packages[`node_modules/${name}`];
        if (release.version === installed.version) {
          assert.equal(release.dist.integrity, installed.integrity, `Lock integrity mismatch for ${name}`);
        }
        if ((next.dependencies?.[name] ?? next.devDependencies?.[name]) !== installed.version) return [name, release];
      } catch (error) {
        if (!onFailure) throw error;
        await onFailure(`npm/${name}`, error);
      }
    }))).filter(Boolean);
    if (!pending.length) continue;

    // Always resolve a complete candidate from the original lock. Never splice lockfile fragments.
    async function stage(entries) {
      const releases = Object.fromEntries(entries);
      const next = updatePackagePins(manifest, lock, releases);
      const resolved = await resolveLock(next, lock);
      // The synchronized editor update owns jschardet's source revision, notices and integrity.
      if (directory === '.') assert.deepEqual(resolved.packages['node_modules/jschardet'], lock.packages['node_modules/jschardet'], 'Unexpected jschardet change');
      for (const group of ['dependencies', 'devDependencies']) {
        assert.deepEqual(resolved.packages[''][group], next[group], `Lock mismatch for ${group}`);
        for (const name of Object.keys(next[group] || {})) {
          const key = `node_modules/${name}`;
          const pin = resolved.packages[key];
          if (!Object.hasOwn(releases, name)) {
            assert.deepEqual(pin, lock.packages[key], `Unexpected lock change for ${name}`);
            continue;
          }
          assert.equal(pin.version, next[group][name], `Lock version mismatch for ${name}`);
          assert.ok(pin.integrity && pin.integrity === releases[name].dist.integrity, `Lock integrity mismatch for ${name}`);
          assert.equal(pin.license, releases[name].license, `Lock licence mismatch for ${name}`);
        }
      }
      changes.set(manifestFile, json(next));
      changes.set(lockFile, json(resolved));
    }

    try {
      await stage(pending);
    } catch (error) {
      if (!onFailure) throw error;
      if (pending.length === 1) {
        await onFailure(`npm/${pending[0][0]}`, error);
        continue;
      }
      const accepted = [];
      for (const entry of pending) {
        try {
          await stage([...accepted, entry]);
          accepted.push(entry);
        } catch (failure) {
          await onFailure(`npm/${entry[0]}`, failure);
        }
      }
    }
  }
  for (const [file, bytes] of changes) await writeFile(file, bytes);
  return changes.size ? 'Updated Playground npm manifests and lockfiles.' : 'No eligible Playground npm package updates.';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await updatePackages({ onFailure: reportFailure }));
