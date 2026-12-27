import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { updateExtensions, githubExtensionRelease } from '../scripts/update-extensions.mjs';

const zip = Buffer.from('504b0304ff', 'hex');
const digest = algorithm => createHash(algorithm).update(zip).digest('hex');
function release(id, version, name = id === 'weblinks' ? `pkg-weblinks-${version}.zip` : `pkg_patchtester_${version}.zip`) {
  return { tag_name: version, draft: false, prerelease: false, assets: [{ name, digest: 'sha256:' + digest('sha256'),
    browser_download_url: `https://github.com/joomla-extensions/${id}/releases/download/${version}/${name}` }] };
}

test('GitHub extension releases require an exact official ZIP, stable tag and published digest', () => {
  for (const field of ['prerelease', 'draft']) assert.throws(() => githubExtensionRelease('weblinks', { ...release('weblinks', '5.2.1'), [field]: true }));
  const item = release('weblinks', '5.2.1');
  assert.equal(githubExtensionRelease('weblinks', item).sha256, digest('sha256'));
  const resolve = asset => githubExtensionRelease('weblinks', { ...item, assets: [{ ...item.assets[0], ...asset }] });
  assert.throws(() => resolve({ digest: null }), /SHA-256/);
  assert.throws(() => resolve({ browser_download_url: 'https://example.invalid/pkg-weblinks-5.2.1.zip' }), /found 0/);
});

test('Patch Tester accepts one official package or legacy component and ignores other archives', () => {
  const legacy = release('patchtester', '5.0.1', 'com_patchtester_5.0.1.zip');
  assert.equal(githubExtensionRelease('patchtester', legacy).url, legacy.assets[0].browser_download_url);
  const item = release('patchtester', '5.1.0');
  const [pkg] = item.assets;
  const asset = name => release('patchtester', '5.1.0', name).assets[0];
  const resolve = (...assets) => githubExtensionRelease('patchtester', { ...item, assets });
  assert.deepEqual(resolve(asset('pkg_patchtester_5.1.0.tar.gz'), pkg), {
    version: '5.1.0', url: pkg.browser_download_url, sha256: digest('sha256'),
  });
  assert.throws(() => resolve(pkg, asset('com_patchtester_5.1.0.zip')), /found 2/);
  assert.throws(() => resolve(asset('pkg_patchtester_5.0.1.zip')), /found 0/);
  assert.throws(() => resolve({ ...pkg, browser_download_url: legacy.assets[0].browser_download_url }), /found 0/);
  assert.throws(() => resolve({ ...pkg, digest: 'sha256:1234' }), /SHA-256/);
});

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'playground-extensions-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = path.join(root, 'deploys');
  await mkdir(directory);
  await writeFile(path.join(root, 'versions.json'), '{}');
  const pin = url => ({ url, sha256: '1'.repeat(64) });
  const jcbPin = major => pin(`https://github.com/joomengine/pkg-component-builder/archive/refs/tags/v${major}.1.0.zip`);
  const directoryPin = major => pin(`https://codeload.github.com/joomengine/pkg-servicedirectory/zip/${major.repeat(40)}`);
  const recipes = {
    jcb: { variants: { 5: { extensions: [jcbPin('5')] }, 6: { extensions: [jcbPin('6')] } } },
    'jcb-mcp': { variants: { 6: { extensions: [jcbPin('6'), pin('https://codeload.github.com/joomengine/mcp_package/zip/refs/tags/v1.0.1')] } } },
    servicedirectory: { variants: { 5: { extensions: [directoryPin('5')] }, 6: { extensions: [directoryPin('6')] } } },
    patchtester: { configuration: { extensions: [pin(release('patchtester', '5.0.1', 'com_patchtester_5.0.1.zip').assets[0].browser_download_url)] } },
    weblinks: { configuration: { extensions: [pin(release('weblinks', '5.0.0').assets[0].browser_download_url)] } },
  };
  for (const [id, value] of Object.entries(recipes)) await writeFile(path.join(directory, `${id}.json`), JSON.stringify(value));
  const recipe = async id => JSON.parse(await readFile(path.join(root, `deploys/${id}.json`), 'utf8'));
  const state = { downloads: 0, checksum: digest('sha512') };
  const token = 'fixture-token';
  async function fetchImpl(value, init = {}) {
    const url = new URL(value);
    const auth = new Headers(init.headers).get('Authorization');
    if (url.origin === 'https://api.github.com') {
      assert.equal(auth, `Bearer ${token}`);
      assert.equal(init.redirect, 'error');
      const id = url.pathname.split('/')[3];
      return Response.json(release(id, id === 'patchtester' ? '5.1.0' : '20.0.1'));
    }
    assert.equal(auth, null);
    if (url.origin === 'https://github.com') { state.downloads++; return new Response(zip); }
    assert.equal(url.origin, 'https://raw.githubusercontent.com');
    if (url.pathname.endsWith('pkg_servicedirectory.xml')) {
      const major = url.pathname.split('/')[3][0];
      return new Response(`<extension><version>${major}.0.4</version></extension>`);
    }
    const major = url.pathname.match(/\/(\d+)\.x\//)?.[1];
    const service = url.pathname.includes('Joomla-Service-Directory');
    const mcp = url.pathname.includes('/mcp_package/');
    const repository = service ? 'pkg-servicedirectory' : mcp ? 'mcp_package' : 'pkg-component-builder';
    const element = service ? 'pkg_servicedirectory' : mcp ? 'pkg_joomengine_mcp' : 'pkg_component_builder';
    const version = service && major === '5' ? '5.0.4' : `${major || '1'}.99.1`;
    const records = [version, version + '-alpha2'].map(tag => `<update><element>${element}</element><version>${tag}</version><downloadurl>https://github.com/joomengine/${repository}/archive/refs/tags/v${tag}.zip</downloadurl><sha512>${state.checksum}</sha512></update>`);
    return new Response(`<updates>${records.join('')}</updates>`);
  }
  const retired = async () => JSON.parse(await readFile(path.join(root, 'versions.json'))).retiredJcb;
  return { options: { root, fetchImpl, token }, recipe, recipes, state, retired, jcbPin };
}

test('refresh updates both JCB recipes together, skips previews and keeps post-tag Service Directory fixes', async t => {
  const { options, recipe, recipes, state, retired, jcbPin } = await fixture(t);
  state.checksum = 'f'.repeat(128);
  await assert.rejects(updateExtensions(options), /checksum/);
  for (const id of Object.keys(recipes)) assert.deepEqual(await recipe(id), recipes[id]);
  assert.equal(await retired(), undefined);
  state.checksum = digest('sha512');
  assert.deepEqual(await updateExtensions(options), ['jcb', 'jcb-mcp', 'patchtester', 'servicedirectory', 'weblinks']);
  assert.deepEqual((await recipe('patchtester')).configuration.extensions, [{
    url: 'https://github.com/joomla-extensions/patchtester/releases/download/5.1.0/pkg_patchtester_5.1.0.zip',
    sha256: digest('sha256'),
  }]);
  const jcb = (await recipe('jcb')).variants['6'].extensions[0];
  assert.deepEqual((await recipe('jcb-mcp')).variants['6'].extensions[0], jcb);
  assert.match(jcb.url, /\/v6\.99\.1\.zip$/);
  assert.equal(jcb.sha256, digest('sha256'));
  assert.equal(jcb.sha512, digest('sha512'));
  assert.deepEqual((await recipe('servicedirectory')).variants['5'], recipes.servicedirectory.variants['5']);
  assert.deepEqual(await retired(), ['5','6'].map(major => ({ version: `${major}.1.0`, package: jcbPin(major) })));
  const count = state.downloads;
  assert.deepEqual(await updateExtensions(options), []);
  assert.equal(state.downloads, count, 'Unchanged package checksums require no new ZIP transfers.');
});

test('a bad release and a failed JCB download leave their pins intact while independent packages advance', async t => {
  const { options, recipe, recipes, retired, jcbPin } = await fixture(t);
  const failures = new Map();
  const partial = {
    ...options,
    onFailure: (label, error) => failures.set(label, error.message),
    fetchImpl(url, init) {
      if (url.includes('/patchtester/')) return Response.json(release('patchtester', '5.1.0', 'unexpected.zip'));
      if (url.includes('/pkg-component-builder/archive/refs/tags/v6.')) return new Response(Buffer.concat([zip, zip]));
      return options.fetchImpl(url, init);
    },
  };
  assert.deepEqual(await updateExtensions(partial), ['jcb', 'jcb-mcp', 'servicedirectory', 'weblinks']);
  assert.equal(failures.size, 2);
  assert.match(failures.get('patchtester'), /found 0/);
  assert.match(failures.get('jcb-6'), /checksum/);
  assert.deepEqual(await recipe('patchtester'), recipes.patchtester);
  assert.deepEqual((await recipe('jcb')).variants['6'].extensions[0], jcbPin('6'));
  const [jcb, mcp] = (await recipe('jcb-mcp')).variants['6'].extensions;
  assert.deepEqual(jcb, jcbPin('6'));
  assert.match(mcp.url, /v1\.99\.1\.zip$/);
  assert.match((await recipe('jcb')).variants['5'].extensions[0].url, /v5\.99\.1\.zip$/);
  assert.deepEqual(await retired(), [{ version: '5.1.0', package: jcbPin('5') }]);
  failures.clear();
  assert.deepEqual(await updateExtensions(partial), []);
  assert.deepEqual([...failures.keys()].sort(), ['jcb-6', 'patchtester']);
  assert.deepEqual(await updateExtensions(options), ['jcb', 'jcb-mcp', 'patchtester']);
  assert.deepEqual(await retired(), ['5', '6'].map(major => ({ version: `${major}.1.0`, package: jcbPin(major) })));
  assert.deepEqual(await updateExtensions(options), []);
});

test('a changed GitHub ZIP must match its advertised digest before the recipe advances', async t => {
  const { options, recipe, recipes } = await fixture(t);
  const failures = [];
  const changed = await updateExtensions({
    ...options,
    onFailure: (label, error) => failures.push([label, error.message]),
    fetchImpl(url, init) {
      if (url.includes('/patchtester/releases/download/')) return new Response(Buffer.concat([zip, zip]));
      return options.fetchImpl(url, init);
    },
  });
  assert.deepEqual(changed, ['jcb', 'jcb-mcp', 'servicedirectory', 'weblinks']);
  assert.equal(failures.length, 1);
  assert.equal(failures[0][0], 'patchtester');
  assert.match(failures[0][1], /sha256 checksum/);
  assert.deepEqual(await recipe('patchtester'), recipes.patchtester);
});

test('conflicting history and unavailable feeds cannot affect a verified shared JCB update', async t => {
  const { options, recipe, recipes, retired, jcbPin } = await fixture(t);
  const conflict = { version: '5.1.0', package: { ...jcbPin('5'), sha256: '2'.repeat(64) } };
  await writeFile(path.join(options.root, 'versions.json'), JSON.stringify({ retiredJcb: [conflict] }));
  const failures = new Map();
  await updateExtensions({
    ...options,
    onFailure: (label, error) => failures.set(label, error.message),
    fetchImpl(url, init) {
      if (url.includes('/mcp_package/') || url.includes('/Joomla-Service-Directory/refs/heads/5.x/')) {
        return new Response(null, { status: 404 });
      }
      return options.fetchImpl(url, init);
    },
  });
  assert.deepEqual([...failures.keys()].sort(), ['jcb-5', 'mcp', 'servicedirectory-5']);
  assert.match(failures.get('jcb-5'), /Conflicting historical/);
  const { variants } = await recipe('jcb');
  assert.deepEqual(variants['5'].extensions[0], jcbPin('5'));
  const [jcb, mcp] = (await recipe('jcb-mcp')).variants['6'].extensions;
  assert.match(jcb.url, /v6\.99\.1\.zip$/);
  assert.deepEqual(variants['6'].extensions[0], jcb);
  assert.deepEqual(mcp, recipes['jcb-mcp'].variants['6'].extensions[1]);
  assert.deepEqual(await retired(), [conflict, { version: '6.1.0', package: jcbPin('6') }]);
  const service = await recipe('servicedirectory');
  assert.deepEqual(service.variants['5'], recipes.servicedirectory.variants['5']);
  assert.match(service.variants['6'].extensions[0].url, /v6\.99\.1\.zip$/);
});
