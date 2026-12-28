import { cp, lstat, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inventory, sha256 } from './assets.mjs';
import { writeBuildIdentity } from './build-identity.mjs';
import { stageDeployCatalog } from './deploys.mjs';
import { extensionDownloads } from './extension-downloads.mjs';
import { stageSiteBrand } from './site-brand.mjs';
import { resolveLiveConfiguration } from './live-config.mjs';
import { normalizeLiveSettings } from '../src/live-config.mjs';
import { normalizeSiteDefaults, normalizeSiteFeatures, siteFeatureStyles } from '../src/site-features.mjs';
import { parseCatalog } from '../src/config.mjs';
import { deploymentPhpVersions } from '../src/deployment-compatibility.mjs';

const officialRepository = 'joomengine/playground';

export function sitePublicUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('publicUrl must be an HTTPS site URL with an optional project path.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

async function optionalStat(filename) {
  try { return await lstat(filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

// A profile is public build input. In particular, checked-out symlinks must
// never turn an asset or recipe into a read from elsewhere on the runner.
async function checkSiteDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) await checkSiteDirectory(path.join(directory, entry.name));
    else if (!entry.isFile()) throw new Error(`Site inputs must be ordinary files: ${entry.name}`);
  }
}

export async function readSiteProfile(siteDirectory) {
  const stat = await optionalStat(siteDirectory);
  if (!stat) return {};
  if (!stat.isDirectory()) throw new Error('The site override must be a directory.');
  await checkSiteDirectory(siteDirectory);
  const filename = path.join(siteDirectory, 'playground.json');
  if (!await optionalStat(filename)) return {};
  const profile = JSON.parse(await readFile(filename, 'utf8'));
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      Object.keys(profile).some(key => !['schemaVersion', 'publicUrl', 'brand', 'features', 'defaults', 'live'].includes(key))) {
    throw new Error('Unsupported site/playground.json field or format.');
  }
  if (profile.schemaVersion !== undefined && profile.schemaVersion !== 1) throw new Error('Unsupported Playground site schema version.');
  if ('publicUrl' in profile) profile.publicUrl = sitePublicUrl(profile.publicUrl);
  if ('features' in profile) profile.features = normalizeSiteFeatures(profile.features);
  if ('live' in profile) profile.live = normalizeLiveSettings(profile.live);
  if ('defaults' in profile) profile.defaults = normalizeSiteDefaults(profile.defaults);
  return profile;
}

export async function sourceBuildUrl({ root, profile, environment = process.env }) {
  if (profile.publicUrl || environment.PLAYGROUND_PUBLIC_URL) return sitePublicUrl(profile.publicUrl || environment.PLAYGROUND_PUBLIC_URL);
  const cnamePath = path.join(root, 'CNAME');
  const domain = await optionalStat(cnamePath) ? (await readFile(cnamePath, 'utf8')).trim() : '';
  const repository = environment.GITHUB_REPOSITORY;
  // A source fork may already have its own custom CNAME committed.
  if (repository && repository.toLowerCase() !== officialRepository && (!domain || domain === 'playground.joomengine.org')) {
    const [owner, name] = repository.split('/');
    const hostname = `${owner.toLowerCase()}.github.io`;
    return sitePublicUrl(`https://${hostname}/${name.toLowerCase() === hostname ? '' : name}`);
  }
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new Error('CNAME must contain one valid deployment hostname.');
  }
  return sitePublicUrl(`https://${domain}/`);
}

export function groupedToolbarShell(html) {
  return html.replace(/<html\b/i, '<html data-toolbar-layout="grouped"')
    .replace('<link rel="stylesheet" href="./src/styles.css">', '$&\n  <link rel="stylesheet" href="./src/grouped-toolbar.css">');
}

export async function stageSiteShell({ directory, siteDirectory, profile, manifest, sourceRepository }) {
  const { canonicalUrl } = manifest.deployment;
  if (manifest.live) {
    await writeFile(path.join(directory, 'config/live.json'), `${JSON.stringify(manifest.live, null, 2)}\n`);
  }
  const url = new URL(canonicalUrl);
  const cname = path.join(directory, 'CNAME');
  if (url.pathname === '/' && !url.hostname.endsWith('.github.io')) await writeFile(cname, `${url.hostname}\n`);
  else await rm(cname, { force: true });

  const hasSite = Boolean(await optionalStat(siteDirectory));
  if (hasSite) await stageSiteBrand({ directory, siteDirectory, profile });
  if (profile.defaults?.phpVersion) {
    const phpVersion = profile.defaults.phpVersion;
    const catalog = parseCatalog(manifest);
    const recipes = JSON.parse(await readFile(path.join(directory, 'deploys/catalog.json'), 'utf8'));
    const compatible = catalog.joomla.filter(release => {
      if (profile.features?.phpVersion !== false) return release.php.includes(phpVersion);
      const id = recipes.defaultsByJoomla?.[release.version.split('.')[0]] ?? recipes.default;
      const preset = recipes.deploys.find(entry => entry.id === id);
      return deploymentPhpVersions(preset, release).includes(phpVersion);
    });
    const selected = compatible.find(release => release.version === catalog.defaults.joomlaVersion) ?? compatible[0];
    if (!selected) throw new Error(`PHP ${phpVersion} is unavailable for this site's default deployment.`);
    manifest.defaults = { ...manifest.defaults, joomlaVersion: selected.version, phpVersion };
  }
  const indexPath = path.join(directory, 'index.html');
  let html = await readFile(indexPath, 'utf8');
  const canonical = /<link rel="canonical" href="[^"]*">/;
  if (!canonical.test(html)) throw new Error('Missing canonical URL in Playground shell.');
  html = html.replace(canonical, () => `<link rel="canonical" href="${canonicalUrl.replaceAll('&', '&amp;')}">`);
  // Only a source build supplies the repository. Fork composition starts with
  // a fresh shell and must never inherit the published engine's toolbar choice.
  const official = sourceRepository?.toLowerCase() === officialRepository;
  const layout = profile.defaults?.toolbarLayout ?? (official ? 'grouped' : 'classic');
  if (layout === 'grouped') html = groupedToolbarShell(html);
  if (hasSite) {
    const config = { schemaVersion: 1, features: profile.features ?? {}, defaults: profile.defaults ?? {},
      extensionDownloads: await extensionDownloads(siteDirectory, directory) };
    const css = siteFeatureStyles(config.features);
    const json = JSON.stringify(config).replaceAll('<', '\\u003c');
    html = html.replace('</head>', () => `<script type="application/json" id="playground-site">${json}</script>\n${css ? `<style id="playground-features">${css}</style>\n` : ''}</head>`);
    const assets = await optionalStat(path.join(directory, 'site')) ? await inventory(path.join(directory, 'site')) : [];
    manifest.site = { schemaVersion: 1, sha256: sha256(JSON.stringify([profile, assets, await inventory(path.join(directory, 'deploys')), html])) };
  }
  await writeFile(indexPath, html);
}

export async function writeSiteManifest(directory, manifest) {
  await writeFile(path.join(directory, 'assets/manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeBuildIdentity(directory, manifest);
  const files = (await inventory(directory)).filter(item => item.path !== 'asset-inventory.json');
  await writeFile(path.join(directory, 'asset-inventory.json'), `${JSON.stringify(files, null, 2)}\n`);
}

/** Compose a downstream site in a verified copy of the published engine. */
export async function applySiteBuild({ root, directory, siteDirectory, canonicalUrl, sourceCommit, upstream, environment = process.env }) {
  const manifest = JSON.parse(await readFile(path.join(directory, 'assets/manifest.json'), 'utf8'));
  const marker = JSON.parse(await readFile(path.join(directory, 'build.json'), 'utf8'));
  if (!/^[a-f0-9]{40}$/.test(sourceCommit || '') || !/^[a-f0-9]{64}$/.test(upstream?.buildId || '')
      || marker.id !== upstream.buildId || manifest.sourceCommit !== upstream.sourceCommit || manifest.upstreamEngine) {
    throw new Error('Downstream composition requires the matching official engine and a fork source commit.');
  }
  const profile = await readSiteProfile(siteDirectory);
  // Replace the engine's Live settings with the fork's own opt-in and endpoint.
  manifest.live = resolveLiveConfiguration(manifest.live, profile, environment);
  canonicalUrl = sitePublicUrl(profile.publicUrl ?? canonicalUrl);
  const seedPackages = manifest.deploys.packages;
  manifest.upstreamEngine = { ...upstream };
  manifest.sourceCommit = sourceCommit;
  manifest.deployment = { ...manifest.deployment, canonicalUrl, domain: new URL(canonicalUrl).hostname };
  // Start from the official shell and recipe sources. The seed contains the
  // compiled runtime and verified archives and may already have prepared recipes.
  await cp(path.join(root, 'index.html'), path.join(directory, 'index.html'));
  await rm(path.join(directory, 'deploys'), { recursive: true, force: true });
  manifest.deploys = await stageDeployCatalog({ root, staging: directory, assets: path.join(directory, 'assets'),
    cache: path.join(root, '.cache'), canonicalUrl, siteDirectory, seedPackages });
  await stageSiteShell({ directory, siteDirectory, profile, manifest });
  await writeSiteManifest(directory, manifest);
  return manifest;
}
