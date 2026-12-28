import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { downloadVerified, extractTarGzip, hashFile, verifyBridgeBundle } from './assets.mjs';
import { stageDeployCatalog } from './deploys.mjs';
import { stageVersionCatalog } from './version-catalog.mjs';
import { pinnedJcbPackages } from '../src/jcb-selection.mjs';
import { phpRuntimeAssetPath } from './build-identity.mjs';
import { stageCurl } from './curl.mjs';
import { stageSodium } from './sodium.mjs';
import { applyCgiRequestOverlay } from './cgi-request-overlay.mjs';
import { applyBridgeErrorOverlay, bridgeRuntimeAssetPath } from './bridge-error-overlay.mjs';
import { stageCodeAssets } from './code-assets.mjs';
import { stageAdminer } from './prepare-adminer.mjs';
import { validateCompatibilityConfiguration } from '../src/isolation-bootstrap.mjs';
import { stagePhpDebugHttp, applyPhpDebugWorkerOverlay } from './phpdbg.mjs';
import { loadPhpRuntime } from './php-runtime.mjs';
import { matchesNativeRuntime } from './native-runtime.mjs';
import { normalizeNetworkConfig } from '../src/network-config.mjs';
import { resolveLiveConfiguration } from './live-config.mjs';
import { build } from 'esbuild';
import { readSiteProfile, sourceBuildUrl, stageSiteShell, writeSiteManifest } from './site-build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const versions = await loadPhpRuntime({ root });
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
const browserCompatibility = validateCompatibilityConfiguration(JSON.parse(await readFile(path.join(root, 'config/browser-compatibility.json'), 'utf8')));
const deploymentEnvironment = process.env.PLAYGROUND_DEPLOYMENT_ENV || 'production';
if (!['production', 'staging'].includes(deploymentEnvironment)) throw new Error('Invalid Playground deployment environment.');
const networkConfigurationPath = deploymentEnvironment === 'staging' ? 'config/network.staging.json' : 'config/network.json';
const network = normalizeNetworkConfig(JSON.parse(await readFile(path.join(root, networkConfigurationPath), 'utf8')));
const siteDirectory = path.join(root, 'site');
const profile = await readSiteProfile(siteDirectory);
const liveConfigurationPath = deploymentEnvironment === 'staging' ? 'config/live.staging.json' : 'config/live.json';
const live = resolveLiveConfiguration(JSON.parse(await readFile(path.join(root, liveConfigurationPath), 'utf8')), profile);
const canonicalUrl = await sourceBuildUrl({ root, profile });
const domain = new URL(canonicalUrl).hostname;
const cache = path.join(root, '.cache');
const destination = path.join(root, 'dist');
const driverDirectory = path.resolve(root, process.env.MARIADB_DRIVER_DIR || '.cache/native');
const sodiumDirectory = path.resolve(root, process.env.SODIUM_EXTENSION_DIR || '.cache/sodium');
const curlDirectory = path.resolve(root, process.env.CURL_EXTENSION_DIR || '.cache/curl');
const phpdbgDirectory = path.resolve(root, process.env.PHPDBG_EXTENSION_DIR || '.cache/phpdbg');
const extensionPackages = [
  'zlib', 'libxml', 'xml', 'dom', 'simplexml', 'xmlreader', 'xmlwriter',
  'iconv', 'mbstring', 'intl', 'libzip', 'gd', 'openssl', 'phar', 'sqlite',
];
await mkdir(cache, { recursive: true });
const staging = await mkdtemp(path.join(cache, 'site-'));
const assets = path.join(staging, 'assets');

async function versionNativeArtifact(artifact) {
  const original = artifact.url;
  artifact.url = `extensions/${artifact.sha256}/${path.posix.basename(original)}`;
  await mkdir(path.dirname(path.join(assets, artifact.url)), { recursive: true });
  await rename(path.join(assets, original), path.join(assets, artifact.url));
  return artifact;
}

async function copyRuntimePackage(version, name, base) {
  const directory = path.join(version.runtimeDirectory, 'packages', name);
  const target = path.join(assets, base, name);
  await mkdir(target, { recursive: true });
  for (const filename of await readdir(directory)) {
    if (!/\.(?:m?js|wasm|data|so|dat)$/.test(filename) && !/^(?:LICENSE(?:-GPL)?|NOTICE|package\.json)$/.test(filename)) continue;
    const source = path.join(directory, filename);
    if (!(await stat(source)).isFile()) throw new Error(`Unexpected package asset: ${name}/${filename}`);
    await cp(source, path.join(target, filename));
  }
}

async function relativeLibraryFile(url, version, base) {
  const filename = fileURLToPath(url);
  const relative = path.relative(path.join(version.runtimeDirectory, 'packages'), filename).split(path.sep).join('/');
  if (relative.startsWith('../') || path.isAbsolute(relative)) throw new Error(`Package asset outside verified PHP release: ${url}`);
  const staged = path.posix.join(base, relative);
  await stat(path.join(assets, staged));
  return staged;
}

try {
  console.log(`Staging PHP int64 ${versions.runtime.version} and its matching extensions…`);
  await mkdir(assets, { recursive: true });
  await stageAdminer(path.join(assets, 'adminer'));
  console.log('Bundling the lazy-loaded JoomEngine Code workbench…');
  const code = await stageCodeAssets({ root, assets });
  const packages = [];
  const fflatePin = lock.packages['node_modules/fflate'];
  if (fflatePin?.version !== pkg.dependencies.fflate) throw new Error('fflate lock mismatch');
  await mkdir(path.join(assets, 'fflate'));
  await cp(path.join(root, 'node_modules/fflate/esm/browser.js'), path.join(assets, 'fflate/browser.js'));
  await cp(path.join(root, 'node_modules/fflate/LICENSE'), path.join(assets, 'fflate/LICENSE'));
  packages.push({ name: 'fflate', version: fflatePin.version, integrity: fflatePin.integrity, url: fflatePin.resolved });

  const mailPin = lock.packages['node_modules/postal-mime'];
  if (!mailPin?.integrity || mailPin.version !== pkg.dependencies['postal-mime']) {
    throw new Error('postal-mime lock mismatch');
  }
  await mkdir(path.join(assets, 'mail'));
  await build({ absWorkingDir: root, entryPoints: ['src/mail/parser.mjs'],
    outfile: path.join(assets, 'mail/parser.mjs'), bundle: true, format: 'esm',
    platform: 'browser', target: 'es2022', minify: true, logLevel: 'warning' });
  await cp(path.join(root, 'node_modules/postal-mime/LICENSE.txt'), path.join(assets, 'mail/LICENSE.txt'));
  packages.push({ name: 'postal-mime', version: mailPin.version, integrity: mailPin.integrity,
    url: mailPin.resolved, license: 'mail/LICENSE.txt' });

  console.log('Verifying MariaDB release archive and every bundled file…');
  const archive = await downloadVerified(versions.bridge.url, versions.bridge.sha256,
    path.join(cache, `mariadb-${versions.bridge.version}.tar.gz`));
  const bridgeStaging = path.join(staging, 'bridge-release');
  await extractTarGzip(archive, bridgeStaging);
  const bridgeDirectory = path.join(bridgeStaging, `mariadb-wasm-bridge-${versions.bridge.version}`);
  const bridgeManifest = await verifyBridgeBundle(bridgeDirectory, versions.bridge);
  if (versions.nativeDriver.sourceCommit !== versions.bridge.sourceCommit) {
    throw new Error('Native driver sources must belong to the selected bridge release.');
  }
  for (const [filename, expected] of Object.entries(versions.nativeDriver.nativeSources)) {
    if (bridgeManifest.files[`native/${filename}`]?.sha256 !== expected) {
      throw new Error(`Bridge release source differs from the native driver pin: ${filename}`);
    }
  }
  const bridgeTarget = path.join(assets, 'bridge-staging');
  await mkdir(bridgeTarget, { recursive: true });
  for (const filename of ['vendor', 'patches', 'LICENSE', 'NOTICE']) {
    await cp(path.join(bridgeDirectory, filename), path.join(bridgeTarget, filename), { recursive: true });
  }
  await cp(path.join(bridgeDirectory, 'bridge-manifest.json'), path.join(bridgeTarget, 'release-manifest.json'));
  for (const [directory, sourcePins] of [['src', versions.nativeDriver.runtimeSources], ['adapters', versions.nativeDriver.adapterSources]]) {
    for (const [filename, expected] of Object.entries(sourcePins)) {
      if (bridgeManifest.files[`${directory}/${filename}`]?.sha256 !== expected) {
        throw new Error(`Bridge release source differs from the native adapter pin: ${directory}/${filename}`);
      }
    }
    await cp(path.join(bridgeDirectory, directory), path.join(bridgeTarget, directory), { recursive: true });
  }
  const bridgeErrorOverlay = await applyBridgeErrorOverlay(bridgeTarget,
    { manifest: bridgeManifest, upstreamVersion: versions.bridge.version });
  const bridgeAssetPath = bridgeRuntimeAssetPath(versions.bridge.version, versions.bridge.sha256, bridgeErrorOverlay);
  await mkdir(path.dirname(path.join(assets, bridgeAssetPath)), { recursive: true });
  await rename(bridgeTarget, path.join(assets, bridgeAssetPath));
  await rm(bridgeStaging, { recursive: true });

  const php = [];
  await mkdir(path.join(assets, 'extensions'));
  for (const version of versions.php) {
    const runtimeStaging = `php/${version.version}/${version.runtimeArchiveSha256}`;
    for (const name of ['php-cgi-wasm', 'php-dbg-wasm', ...extensionPackages]) await copyRuntimePackage(version, name, runtimeStaging);
    const cgiRequestOverlay = await applyCgiRequestOverlay(path.join(assets, runtimeStaging, 'php-cgi-wasm'),
      { manifest: version.manifest, upstreamVersion: versions.runtime.version });
    const debuggerWorkerOverlay = await applyPhpDebugWorkerOverlay(path.join(assets, runtimeStaging, 'php-dbg-wasm'),
      { minor: version.version, manifest: version.manifest, upstreamVersion: versions.runtime.version });
    const runtimeBase = phpRuntimeAssetPath(version.version, version.runtimeArchiveSha256,
      { 'php-cgi-wasm': cgiRequestOverlay, 'php-dbg-wasm': debuggerWorkerOverlay });
    await rename(path.join(assets, runtimeStaging), path.join(assets, runtimeBase));
    const runtimeArchive = versions.runtime.archives.find(archive => archive.minor === version.version);
    packages.push({ name: '@joomengine/php-wasm-int64', version: versions.runtime.version, php: version.version,
      sha256: runtimeArchive.sha256, url: runtimeArchive.url });
    console.log(`Checking PHP ${version.version} native driver…`);
    const basename = `php${version.version}-pdo-mariadb-wasm`;
    const driver = path.join(driverDirectory, `${basename}.so`);
    const provenance = JSON.parse(await readFile(path.join(driverDirectory, `${basename}.json`), 'utf8'));
    const driverHash = await hashFile(driver);
    if (provenance.schemaVersion !== 1 || provenance.protocolVersion !== versions.bridge.protocolVersion
      || !await matchesNativeRuntime(provenance, version, versions.upstream)
      || provenance.buildScriptSha256 !== await hashFile(new URL('./build-mariadb.mjs', import.meta.url))
      || provenance.extension?.file !== `${basename}.so` || provenance.extension?.sha256 !== driverHash) {
      throw new Error(`Native driver provenance does not match the pinned PHP runtime: ${version.version}`);
    }
    for (const filename of ['pdo_mariadb_wasm.c', 'php_pdo_mariadb_wasm.h', 'config.m4']) {
      if (provenance.nativeSources?.[filename] !== versions.nativeDriver.nativeSources?.[filename]) {
        throw new Error(`Native driver source differs from its pinned build source: ${filename}`);
      }
    }
    const driverLicense = `${basename}.LICENSE`;
    if (provenance.licenses?.length !== 1 || provenance.licenses[0].file !== driverLicense
      || provenance.licenses[0].sha256 !== bridgeManifest.files.LICENSE?.sha256
      || provenance.licenses[0].sha256 !== await hashFile(path.join(driverDirectory, driverLicense))) {
      throw new Error(`Native driver license differs from its verified bridge release: ${version.version}`);
    }
    const sharedLibs = [];
    const files = [];
    for (const name of extensionPackages) {
      const helper = await import(pathToFileURL(path.join(version.runtimeDirectory, 'packages', name, 'index.mjs')));
      for (const library of helper.getLibs({ phpVersion: version.version })) {
        sharedLibs.push({ name: library.name, url: await relativeLibraryFile(library.url, version, runtimeBase), ini: library.ini === true });
      }
      for (const file of helper.getFiles?.({ phpVersion: version.version }) || []) {
        files.push({ name: file.name, parent: file.parent || path.posix.dirname(file.path || `/preload/${file.name}`), url: await relativeLibraryFile(file.url, version, runtimeBase) });
      }
    }
    await cp(driver, path.join(assets, 'extensions', `${basename}.so`));
    await cp(path.join(driverDirectory, `${basename}.json`), path.join(assets, 'extensions', `${basename}.json`));
    await cp(path.join(driverDirectory, driverLicense), path.join(assets, 'extensions', driverLicense));
    const driverArtifact = await versionNativeArtifact({ url: `extensions/${basename}.so`, sha256: driverHash, provenance });
    sharedLibs.push({ name: `${basename}.so`, url: driverArtifact.url, ini: true });
    const curl = await versionNativeArtifact(await stageCurl({ directory: curlDirectory, destination: path.join(assets, 'extensions'), version, upstream: versions.upstream }));
    sharedLibs.push({ name: `php${version.version}-curl.so`, url: curl.url, ini: true });
    const sodium = await versionNativeArtifact(await stageSodium({ directory: sodiumDirectory, destination: path.join(assets, 'extensions'), version, upstream: versions.upstream }));
    sharedLibs.push({ name: `php${version.version}-sodium.so`, url: sodium.url, ini: true });
    const debugHttp = await versionNativeArtifact(await stagePhpDebugHttp({ directory: phpdbgDirectory, destination: path.join(assets, 'extensions'), version, upstream: versions.upstream }));
    php.push({ version: version.version, patchVersion: version.patchVersion, sourceCommit: version.sourceCommit,
      runtimeFingerprint: version.runtimeFingerprint, runtimeArchiveSha256: version.runtimeArchiveSha256,
      abi: version.manifest.abi, label: `PHP ${version.patchVersion}`,
      moduleUrl: `${runtimeBase}/php-cgi-wasm/PhpCgiWorker.mjs`, sharedLibs, files,
      cgiRequestOverlay, debuggerWorkerOverlay, curl, sodium,
      debugger: { moduleUrl: `${runtimeBase}/php-dbg-wasm/PhpDbgWeb.mjs`, http: debugHttp,
        sharedLibs: [...sharedLibs, { name: `php${version.version}-jec-phpdbg-http.so`, url: debugHttp.url, ini: true }] },
      driver: driverArtifact });
  }

  const joomla = [];
  await mkdir(path.join(assets, 'joomla'));
  for (const release of versions.joomla) {
    console.log(`Verifying Joomla ${release.version} distribution…`);
    const filename = `Joomla_${release.version}.zip`;
    const archive = await downloadVerified(release.url, release.sha256, path.join(cache, filename));
    await cp(archive, path.join(assets, 'joomla', filename));
    joomla.push({ ...release, sourceUrl: release.url, url: `joomla/${filename}` });
  }
  const deploys = await stageDeployCatalog({ root, staging, assets, cache, canonicalUrl, siteDirectory });
  console.log('Staging current and forward Joomla/JCB packages…');
  const pinnedJcb = pinnedJcbPackages(JSON.parse(await readFile(path.join(root, 'deploys/jcb.json'), 'utf8')));
  const versionCatalog = await stageVersionCatalog({ assets, cache, pinnedJoomla: versions.joomla,
    stagedJoomla: joomla, pinnedJcb, deployPackages: deploys.packages, githubToken: process.env.GITHUB_TOKEN,
    previousCatalogURL: new URL('assets/version-catalog.json', canonicalUrl).href,
    onNightlyWarning: async message => {
      console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : message);
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `- ${message}\n`);
    } });
  for (const name of ['index.html', 'live.html', 'src', 'config', 'service-worker.mjs', 'LICENSE', 'NOTICE']) {
    await cp(path.join(root, name), path.join(staging, name), { recursive: true });
  }
  // Each artifact includes only its chosen public environment configuration.
  await rm(path.join(staging, 'config/network.staging.json'), { force: true });
  await rm(path.join(staging, 'config/live.staging.json'), { force: true });
  // Publish the selected fallback endpoint with the runtime.
  await writeFile(path.join(staging, 'config/network.json'), `${JSON.stringify(network, null, 2)}\n`);
  await writeFile(path.join(staging, '.nojekyll'), '');
  let sourceCommit;
  try { sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(); }
  catch { throw new Error('Build requires a Git checkout to record source provenance'); }
  const manifest = {
    schemaVersion: 1, projectVersion: pkg.version, sourceCommit, code,
    ...(process.env.GITHUB_RUN_ID ? { engineBuild: { runId: process.env.GITHUB_RUN_ID } } : {}),
    ...(versions.retiredJcb?.length ? { retiredJcb: versions.retiredJcb } : {}),
    ...(versions.retiredJoomla?.length ? { retiredJoomla: versions.retiredJoomla } : {}),
    deployment: { canonicalUrl, domain, environment: deploymentEnvironment },
    browserCompatibility, network, live,
    runtime: versions.runtime, upstream: versions.upstream, nativeDriver: versions.nativeDriver, packages, php, joomla, deploys, versionCatalog,
    bridge: {
      protocolVersion: versions.bridge.protocolVersion,
      sourceCommit: versions.nativeDriver.sourceCommit,
      moduleUrl: `${bridgeAssetPath}/src/index.mjs`,
      adapterUrl: `${bridgeAssetPath}/adapters/php-wasm.mjs`,
      release: { ...versions.bridge, manifestUrl: `${bridgeAssetPath}/release-manifest.json` },
      errorOverlay: bridgeErrorOverlay,
      engine: bridgeManifest.engine,
    },
    defaults: versions.defaults,
  };
  await stageSiteShell({ directory: staging, siteDirectory, profile, manifest, sourceRepository: process.env.GITHUB_REPOSITORY });
  await writeSiteManifest(staging, manifest);
  await chmod(staging, 0o755);
  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  console.log(`Built ${destination} with ${php.length} PHP runtimes and ${joomla.length} Joomla distributions.`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
