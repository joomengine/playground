import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReleaseMetadata } from './release-metadata.mjs';
import { reportFailure } from './update-report.mjs';
import { parsePackageUpdates } from '../src/dynamic-catalog.mjs';
import { downloadCatalogZip } from './version-catalog.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const raw = 'https://raw.githubusercontent.com/joomengine/';
const stable = /^\d+\.\d+\.\d+$/;
const compare = (left, right) => left.localeCompare(right, 'en', { numeric: true });
const releasePackages = {
  // Patch Tester 5.1.0 started bundling the component and console plugin in a package.
  patchtester: version => [`pkg_patchtester_${version}.zip`, `com_patchtester_${version}.zip`],
  weblinks: version => [`pkg-weblinks-${version}.zip`],
};

export function githubExtensionRelease(id, release) {
  const version = release.tag_name?.replace(/^v/, '');
  if (release.draft !== false || release.prerelease !== false || !stable.test(version)) throw new Error(`Invalid stable ${id} release`);
  const names = releasePackages[id](version);
  const base = `https://github.com/joomla-extensions/${id}/releases/download/${release.tag_name}/`;
  const assets = release.assets.filter(asset => names.includes(asset.name) && asset.browser_download_url === base + asset.name);
  if (assets.length !== 1) throw new Error(`Expected one official ${id} release ZIP (${names.join(' or ')}), found ${assets.length}`);
  const [asset] = assets;
  if (!/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error(`Missing or invalid SHA-256 digest for ${asset.name}`);
  return { version, url: asset.browser_download_url, sha256: asset.digest.slice(7) };
}

export async function updateExtensions({ root = project, fetchImpl = fetch, token = process.env.GITHUB_TOKEN, onFailure } = {}) {
  const read = url => readReleaseMetadata(url, fetchImpl, token);
  const recipePath = id => path.join(root, 'deploys', `${id}.json`);
  const versionsPath = path.join(root, 'versions.json');
  const cache = path.join(root, '.cache/packages');
  const files = new Map();
  const changed = new Set();
  const retiredJcb = [];

  // Independent feeds can update different pins in the same recipe. Share one
  // in-memory copy and defer all recipe writes until resolution has finished.
  function load(filename) {
    if (!files.has(filename)) files.set(filename, readFile(filename, 'utf8').then(JSON.parse));
    return files.get(filename);
  }

  async function slot(id, major, repository) {
    const recipe = await load(recipePath(id));
    const config = major ? recipe.variants[major] : recipe.configuration;
    const matches = config.extensions.filter(({ url }) => {
      const source = new URL(url);
      return ['https://github.com', 'https://codeload.github.com'].includes(source.origin) && source.pathname.startsWith(`/${repository}/`);
    });
    if (matches.length !== 1) throw new Error(`Expected one ${repository} extension in ${id} ${major || ''}`);
    return { id, pin: matches[0] };
  }

  async function apply(entry, slots) {
    const { pin } = slots[0];
    if (slots.some(slot => slot.pin.url !== pin.url || slot.pin.sha256 !== pin.sha256 || slot.pin.sha512 !== pin.sha512)) {
      throw new Error('The JCB and JCB + MCP recipes specify different pins for their shared JCB package');
    }
    const sameURL = pin.url === entry.url;
    if (sameURL && ((entry.sha256 && pin.sha256 !== entry.sha256) || (pin.sha512 && entry.sha512 && pin.sha512 !== entry.sha512))) {
      throw new Error(`Published checksum changed for ${entry.url}`);
    }
    let sha256 = entry.sha256;
    if (!sha256 && sameURL && pin.sha512 === entry.sha512) sha256 = pin.sha256;
    // A new GitHub asset must be retrievable and match its published digest
    // before it can join a candidate with other independently verified updates.
    if (!sha256 || !sameURL) {
      const zip = await downloadCatalogZip({ ...entry, ...(sameURL ? { sha256: pin.sha256 } : {}) }, fetchImpl);
      sha256 = zip.sha256;
      await mkdir(cache, { recursive: true });
      await writeFile(path.join(cache, `${sha256}.zip`), zip.bytes);
    }
    for (const { id, pin: target } of slots) {
      if (target.url === entry.url && target.sha256 === sha256 && target.sha512 === entry.sha512) continue;
      Object.assign(target, { url: entry.url, sha256 });
      if (entry.sha512) target.sha512 = entry.sha512;
      changed.add(id);
    }
  }

  async function feed({ url, repository, element, major, slots }) {
    const entries = parsePackageUpdates(await read(url), repository, element)
      .filter(entry => stable.test(entry.version) && (!major || entry.version.startsWith(`${major}.`)))
      .sort((a, b) => compare(b.version, a.version));
    const entry = entries[0];
    if (!entry) throw new Error(`No stable checksummed package in ${url}`);
    if (entries.some(item => item.version === entry.version && item.sha512 !== entry.sha512)) {
      throw new Error(`Conflicting published checksums for ${entry.url}`);
    }
    const { pin } = slots[0];
    let current = pin.url.match(/\/v(\d+\.\d+\.\d+)(?:\.zip)?$/)?.[1];
    if (!current && repository === 'joomengine/pkg-servicedirectory') {
      // These reviewed snapshots can include post-tag fixes. Keep those fixes until the next stable release.
      const commit = pin.url.match(/\/zip\/([a-f0-9]{40})$/)?.[1];
      if (!commit) throw new Error(`Unrecognized Service Directory pin ${pin.url}`);
      const manifest = await read(`${raw}pkg-servicedirectory/${commit}/pkg_servicedirectory.xml`);
      current = manifest.match(/<version>(\d+\.\d+\.\d+)<\/version>/)?.[1];
      if (current === entry.version) return;
    }
    if (!current || compare(entry.version, current) < 0) throw new Error(`Cannot advance ${pin.url} to ${entry.version}`);
    let retired;
    if (repository === 'joomengine/pkg-component-builder' && current !== entry.version) {
      const versions = await load(versionsPath);
      const existing = versions.retiredJcb?.find(item => item.version === current);
      if (existing && (existing.package.url !== pin.url || existing.package.sha256 !== pin.sha256)) {
        throw new Error(`Conflicting historical JCB package for ${current}`);
      }
      if (!existing) retired = { version: current, package: { ...pin } };
    }
    await apply(entry, slots);
    // A failed download or mismatched shared pin leaves the current version active.
    if (retired) retiredJcb.push(retired);
  }

  const updates = [];
  function schedule(label, update) {
    updates.push(update().catch(error => {
      if (!onFailure) throw error;
      return onFailure(label, error);
    }));
  }

  for (const major of ['5', '6']) {
    schedule(`jcb-${major}`, async () => {
      const repository = 'joomengine/pkg-component-builder';
      const slots = [await slot('jcb', major, repository)];
      if (major === '6') slots.push(await slot('jcb-mcp', major, repository));
      await feed({ url: `${raw}Joomla-Component-Builder/refs/heads/${major}.x/componentbuilder_update_server.xml`,
        element: 'pkg_component_builder', repository, major, slots });
    });
    schedule(`servicedirectory-${major}`, async () => {
      const repository = 'joomengine/pkg-servicedirectory';
      await feed({ url: `${raw}Joomla-Service-Directory/refs/heads/${major}.x/update_server.xml`,
        element: 'pkg_servicedirectory', repository, major, slots: [await slot('servicedirectory', major, repository)] });
    });
  }
  schedule('mcp', async () => {
    const repository = 'joomengine/mcp_package';
    await feed({ url: `${raw}mcp_package/main/.github/joomengine_mcp_update_server.xml`,
      element: 'pkg_joomengine_mcp', repository, slots: [await slot('jcb-mcp', '6', repository)] });
  });
  for (const id of Object.keys(releasePackages)) {
    schedule(id, async () => {
      const repository = `joomla-extensions/${id}`;
      const entry = githubExtensionRelease(id, JSON.parse(await read(`https://api.github.com/repos/${repository}/releases/latest`)));
      const target = await slot(id, null, repository);
      const current = new URL(target.pin.url).pathname.split('/')[5]?.replace(/^v/, '');
      if (!stable.test(current) || compare(entry.version, current) < 0) throw new Error(`Cannot advance ${id} from ${current} to ${entry.version}`);
      await apply(entry, [target]);
    });
  }
  await Promise.all(updates);
  const writes = [...changed].map(recipePath);
  if (retiredJcb.length) {
    const versions = await load(versionsPath);
    versions.retiredJcb ??= [];
    versions.retiredJcb.push(...retiredJcb.sort((a, b) => compare(a.version, b.version)));
    writes.push(versionsPath);
  }
  for (const filename of writes) {
    const temporary = `${filename}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(await load(filename), null, 2) + '\n');
    await rename(temporary, filename);
  }
  return [...changed].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const changed = await updateExtensions({ onFailure: reportFailure });
  console.log(changed.length ? `Updated extension recipes: ${changed.join(', ')}` : 'No extension recipe changes.');
}
