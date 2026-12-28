import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { catalogWithSelectedJoomlaPackage, normalizeConfiguration, readURLConfiguration } from '../src/config.mjs';
import { catalogForRestoredSite } from '../src/site-import.mjs';
import { readRuntimeViewURL } from '../src/runtime-views.mjs';
import { siteLaunchURL, siteSharedConfiguration, allowedSiteSelection, siteStorageKey } from '../src/site-features.mjs';

const source = await readFile(new URL('../src/app.mjs', import.meta.url), 'utf8');
const initializeSource = source.slice(source.indexOf('async function initialize() {'), source.indexOf('\nasync function startInterface()'));
const base = 'https://example.test/playground/';
const liveSite = { deployId: 'jcb', joomlaVersion: '6.1.0', phpVersion: '8.4', storageKey: 'live', persistence: true, initialPath: '/' };
async function initialize({ url = base, saved = false, live = null, active = null, attachFailure = false, siteFeatures = {}, siteDefaults = {} } = {}) {
  const calls = { launch: [], attach: [], countdown: 0, errors: [] }, elements = new Map();
  const context = {
    URL, Map, Boolean, Object, siteFeatures, siteDefaults, siteLaunchURL, siteSharedConfiguration, allowedSiteSelection, siteStorageKey, setInterval() {},
    location: { href: url }, document: { hidden: false, documentElement: { dataset: {} } },
    $: id => { if (!elements.has(id)) elements.set(id, {}); return elements.get(id); },
    fields: { phpVersion: {}, deployId: {} }, deploymentURL: base,
    savedState: { active: saved ? 'live' : null, sites: saved ? { live: liveSite } : {} },
    preferences: {}, busy: false, launching: false, automaticLaunchPaused: false,
    catalogRefreshInterval: 300_000, companionRuntime: null,
    readURLConfiguration, readRuntimeViewURL, readActiveRuntimeView: () => active, readLiveMetadata: () => live,
    async connectRuntimeView(selection) { calls.attach.push(selection); if (attachFailure) throw new Error('Owner unavailable'); },
    launchCountdown: { start() { calls.countdown++; } },
    async launch(options) { calls.launch.push(options); },
    async initializeLocale() {}, getLocale: () => 'en-GB', async loadDeploymentDocument() { throw new Error('Unexpected document'); },
    setFocusMode() {}, activity() {}, async prepareEnvironment() { return {}; },
    buildUpdates: { async check() { return false; } }, password: () => 'initial-password', administrator: () => ({}),
    networkFetch: async () => ({ ok: true, async json() { return {}; } }),
    async loadDeployCatalog() { return { deploys: [] }; },
    parseCatalog: () => ({ defaults: { joomlaVersion: '6.1.0' }, php: [] }),
    async resolveDeployConfiguration() { return { deploy: {} }; },
    sharedJcbPackages: async () => new Map(), async refreshDynamicCatalog() {}, renderSavedSites() {}, fillJoomlaOptions() {}, fillOptions() {},
    pinnedJoomlaVersion: version => version, defaultSiteKey: () => 'default', findProfile: () => null,
    async resolve(input) { return { configuration: { ...liveSite, storageKey: 'default', ...input }, deploy: {} }; },
    applyConfiguration() {}, setBusy() {}, safeSavedRoute: (path, fallback) => path || fallback,
    t: key => key, displayError(error) { calls.errors.push(error.message); },
  };
  // Run the actual application initializer with isolated catalogs and UI effects.
  // Replacing launch and attach lets these tests prove which startup path wins.
  await runInNewContext(initializeSource.replaceAll('import.meta.url', JSON.stringify(`${base}src/app.mjs`)) + '\ninitialize();', context);
  return { calls, context };
}

test('first visit retains its launch countdown and does not immediately start workers', async () => {
  const { calls } = await initialize();
  assert.equal(calls.countdown, 1);
  assert.deepEqual(calls.launch, []);
  assert.deepEqual(calls.errors, []);
});

test('immediate startup respects explicit launch options and disabled automatic launch', async () => {
  for (const [query, immediate, autoLaunch, launches, countdowns] of [
    ['', true, true, 1, 0],
    ['?immediate=0', true, true, 0, 1],
    ['?immediate=1', false, true, 1, 0],
    ['?start=0', true, true, 0, 0],
    ['', true, false, 0, 0],
  ]) {
    const { calls } = await initialize({ url: base + query, siteDefaults: { immediate }, siteFeatures: { autoLaunch } });
    assert.deepEqual(calls.errors, []);
    assert.deepEqual([calls.launch.length, calls.countdown], [launches, countdowns], query || 'bare URL');
  }
});

test('a saved live site resumes immediately and remains persistent despite an old opt-out URL', async () => {
  const { calls } = await initialize({ url: `${base}?key=live&persist=0`, saved: true });
  assert.equal(calls.countdown, 0);
  assert.equal(calls.launch.length, 1);
  assert.equal(calls.launch[0].resumeOnly, true);
  assert.equal(calls.launch[0].importedConfiguration.persistence, true);
});

test('a stopped saved site stays stopped and retains the source backup and route', async () => {
  const { calls, context } = await initialize({ saved: true, live: { storageKey: 'live', stopped: true, sourceBackupId: 'backup-one', path: '/administrator/' } });
  assert.equal(calls.launch.length, 0);
  assert.equal(calls.countdown, 0);
  assert.equal(context.stoppedSite.configuration.storageKey, 'live');
  assert.equal(context.stoppedSite.path, '/administrator/');
  assert.equal(context.sourceBackupId, 'backup-one');
});

test('an explicit companion URL can never fall through to a new deployment', async () => {
  const { calls } = await initialize({ url: `${base}?view=runtime_view_token_12345678`, attachFailure: true });
  assert.equal(calls.attach.length, 1);
  assert.equal(calls.launch.length, 0);
  assert.equal(calls.countdown, 0);
  assert.deepEqual(calls.errors, ['Owner unavailable']);
});

test('another ordinary browser tab attaches to the active runtime before considering startup', async () => {
  const { calls } = await initialize({ saved: true, active: { token: 'runtime_view_token_12345678', storageKey: 'live', path: '/' } });
  assert.equal(calls.attach.length, 1);
  assert.equal(calls.launch.length, 0);
  assert.equal(calls.countdown, 0);
});

test('leaving Live opens the landing page without attaching, resuming or starting a site', async () => {
  const active = { token: 'runtime_view_token_12345678', storageKey: 'live', path: '/' };
  for (const siteFeatures of [{}, { deployments: false }]) {
    const { calls } = await initialize({ url: base + '?start=0&from=live', active, saved: true,
      siteFeatures, siteDefaults: { immediate: true } });
    assert.deepEqual(calls, { launch: [], attach: [], countdown: 0, errors: [] });
  }
});

test('a stale discovery marker can only resume the saved live site', async () => {
  const { calls } = await initialize({ saved: true, active: { token: 'runtime_view_token_12345678', storageKey: 'live', path: '/' }, attachFailure: true });
  assert.equal(calls.attach.length, 1);
  assert.equal(calls.launch.length, 1);
  assert.equal(calls.launch[0].resumeOnly, true);
  assert.equal(calls.countdown, 0);
  assert.deepEqual(calls.errors, []);
});

test('replacement entry points reject companion writers before creating or preparing a site', () => {
  for (const name of ['launch', 'recoverSite', 'useDeployment', 'applyDeployment']) {
    const declaration = source.indexOf(`async function ${name}(`);
    assert.ok(declaration >= 0, name);
    const guard = source.indexOf('if (!requireOwnerForReplacement()) return;', declaration);
    assert.ok(guard > declaration && guard < declaration + 350, `${name} must guard its entry before any runtime mutation`);
  }
});

test('owner metadata follows completed companion PHP changes without overwriting its deployment path', () => {
  const helper = source.slice(source.indexOf('function hostRuntimeViews() {'), source.indexOf('\nfunction openRuntimeView('));
  let callbacks, saves = 0;
  const context = {
    runtime: {}, runtimeViewHost: null, preferences: {}, deploymentURL: base, lastSavedAt: undefined,
    currentConfig: { ...liveSite, initialPath: '/administrator/', phpSettings: { memoryLimit: '128M' } },
    currentInput: { ...liveSite }, registerRuntimeViewLifecycle() {},
    createRuntimeViewHost(options) { callbacks = options; return {}; },
    activity() {}, rememberCurrentSite() { saves++; },
    JSON, Date,
  };
  runInNewContext(helper + '\nhostRuntimeViews();', context);
  callbacks.onState({ changing: true, configuration: { phpVersion: '8.5', phpSettings: { memoryLimit: '256M' }, initialPath: '/last-visited/' } });
  assert.equal(context.currentConfig.phpVersion, '8.4');
  assert.equal(saves, 0);
  callbacks.onState({ changing: false, configuration: { phpVersion: '8.5', phpSettings: { memoryLimit: '256M' }, initialPath: '/last-visited/' } });
  assert.equal(context.currentConfig.phpVersion, '8.5');
  assert.equal(context.currentInput.phpSettings.memoryLimit, '256M');
  assert.equal(context.currentConfig.initialPath, '/administrator/');
  assert.equal(saves, 1);
});

test('owner recovery selects the exact stopped or failed saved site and checks replacements', async () => {
  const ownerSource = source.slice(source.indexOf('export function getOwnerWorkspace()'), source.indexOf('\nvoid startInterface();')).replace('export function', 'function');
  const storageKey = 'saved-recovery';
  const configuration = { storageKey, persistence: true, siteName: 'Existing' };
  let restored;
  const context = {
    siteFeatures: {}, initialized: true, busy: false, launching: false, closing: false, companionView: false, runtime: null,
    stoppedSite: { workspaceId: 'stopped-id', configuration }, selectedSiteId: storageKey, currentConfig: null,
    savedState: { sites: {} }, administrator: () => ({ username: 'admin' }),
    launchCountdown: { active: false }, pauseAutomaticLaunch() {},
    $: () => ({ textContent: '' }), confirmLiveReplacement: async () => false,
    async recoverSite(input) {
      restored = input;
      context.runtime = { workspace: { id: 'recovery-id' }, configuration: input, healthy: true, recovery: { configured: true, databaseAvailable: true } };
      context.stoppedSite = null;
    },
  };
  const owner = runInNewContext(ownerSource + '\ngetOwnerWorkspace()', context);
  await assert.rejects(owner.perform('recover', { storageKey, replaceWorkspaceId: 'stale-id' }), /changed/);
  await assert.rejects(owner.perform('recover', { storageKey: 'missing' }), /Unknown saved site/);
  const recovered = await owner.perform('recover', { storageKey });
  assert.equal(recovered.phase, 'recovery');
  assert.equal(recovered.workspaceId, 'recovery-id');
  assert.equal(restored.fresh, false);
  assert.equal(restored.storageKey, storageKey);
  context.savedState.sites.other = { storageKey: 'other', persistence: true };
  await assert.rejects(owner.perform('recover', { storageKey: 'other' }), /Cancelled/);
  assert.equal(owner.state().storageKey, storageKey);
  // A failed launch can have a durable saved configuration before it appears in the catalog.
  context.runtime = null;
  context.currentConfig = { storageKey: 'failed-site', persistence: true };
  assert.equal((await owner.perform('recover', { storageKey: 'failed-site' })).storageKey, 'failed-site');
});

test('opening an independent named site refuses persisted, running, stopped and orphaned stores', async () => {
  const ownerSource = source.slice(source.indexOf('export function getOwnerWorkspace()'), source.indexOf('\nvoid startInterface();')).replace('export function', 'function');
  let launched = 0;
  let inventory = [{ id: 'native-id' }];
  const context = {
    siteFeatures: {}, initialized: true, busy: false, launching: false, closing: false, companionView: false, runtime: null, stoppedSite: null,
    launchCountdown: {active: false}, pauseAutomaticLaunch() {}, savedState: {sites: {saved: {}}}, selectedSiteId: null,
    protectedLiveKeys: () => new Set(['running', 'stopped']), runtimeStorageIdentity: async (_base, key) => key === 'orphan' ? 'native-id' : key,
    readSavedState: () => ({sites: {otherTab: {}}}), managedStorage: {list: async () => inventory}, preferences: {}, preferenceKey: 'key', deploymentURL: base,
    resolveOwnerDeployment: async input => ({storageKey: input.configuration.storageKey}),
    freshKeyPending: false, resumeLastRoute: false,
    async launch({ importedConfiguration, verifyUnusedStorage }) {
      if (importedConfiguration.storageKey === 'race') inventory = [{storageKey: 'race'}];
      await verifyUnusedStorage(importedConfiguration.storageKey);
      assert.equal(importedConfiguration.storageKey, 'unused');
      launched++;
      context.runtime = {healthy: true, configuration: importedConfiguration, workspace: {id: 'fresh'}};
      return true;
    },
  };
  const owner = runInNewContext(ownerSource + '\ngetOwnerWorkspace()', context);
  for (const storageKey of ['saved', 'otherTab', 'running', 'stopped', 'orphan', 'race']) {
    await assert.rejects(owner.perform('open', {configuration: {storageKey}}), /workspace_resume/);
  }
  assert.equal(launched, 0);
  assert.equal((await owner.perform('open', {configuration: {storageKey: 'unused'}})).workspaceId, 'fresh');
  assert.equal(launched, 1);
});


test('a stopped materialized site reopens at its exact version after a new stable release', async () => {
  const resolver = source.slice(source.indexOf('function catalogForDeploymentInput('), source.indexOf('function fillOptions('));
  const matching = source.slice(source.indexOf('function matchesInstalledSelection('), source.indexOf('function sameEditorSetup('));
  const packageFor = version => ({ version, url: `https://example.org/Joomla_${version}.zip`, sha256: '1'.repeat(64), php: ['8.4'] });
  const bundled = packageFor('6.2.0'), newest = packageFor('6.2.1');
  const catalog = { php: [{version: '8.4'}], joomla: [newest], defaults: {joomlaVersion: newest.version, phpVersion: '8.4'} };
  const context = { siteFeatures: {}, catalog, pinnedCatalog: {...catalog, joomla: [bundled]}, deploymentURL: base, selectedJoomlaPackages: new Map(),
    runtime: null, savedState: {sites: {}}, fields: {joomlaVersion: {value: ''}}, fillJoomlaOptions() {},
    normalizeConfiguration, catalogWithSelectedJoomlaPackage, catalogForRestoredSite, deploymentDescriptor: () => ({id: 'blank'}),
  };
  const {resolve, existingSiteConfiguration} = runInNewContext(matching + resolver + '\n({resolve, existingSiteConfiguration})', context);
  for (const [version, selected] of [['6.2.0', undefined], ['6.1.9', packageFor('6.1.9')]]) {
    const input = { deployId: 'blank', storageKey: 'saved-site', persistence: true, joomlaVersion: version,
      phpVersion: '8.4', admin: { password: 'local-test-password' }, deploymentRecipe: {name: 'Saved'},
      ...(selected ? {joomlaPackage: selected} : {}) };
    context.savedState.sites[input.storageKey] = input;
    const {configuration} = await resolve(input);
    assert.equal(configuration.joomlaVersion, version);
    assert.equal(context.selectedJoomlaPackages.get(version).version, version);
    assert.equal(context.catalog.defaults.joomlaVersion, '6.2.1');
    // A resume, recovery or checkpoint can enter directly with no prior editor selection.
    context.catalog = catalog;
    context.selectedJoomlaPackages.clear();
    assert.equal(existingSiteConfiguration({...input, deploymentRecipe: undefined}).joomlaVersion, version);
    assert.equal(context.selectedJoomlaPackages.get(version).version, version);
  }
  const uploaded = {joomlaVersion: '5.4.9', phpVersion: '8.4', restoredSite: {joomlaVersion: '5.4.9', php: ['8.4']},
    admin: {password: 'local-test-password'}};
  assert.equal(existingSiteConfiguration(uploaded).joomlaVersion, uploaded.joomlaVersion);
  assert.equal(context.selectedJoomlaPackages.get(uploaded.joomlaVersion).url, undefined);
  assert.throws(() => existingSiteConfiguration({...uploaded, phpVersion: '8.6'}), /not available/);
});

test('a fixed deployment ignores external recipes and preserves its PHP policy and local saved sites', async () => {
  const siteFeatures = { deployments: false, phpVersion: false, autoLaunch: false };
  const { calls } = await initialize({ url: base + '?deploy=other&config=https://example.org/ignored.json&php=8.5#deploy=invalid', saved: true, siteFeatures });
  assert.deepEqual(calls.errors, []);
  assert.equal(calls.countdown, 0);
  assert.equal(calls.launch.length, 0);
  const catalog = { default: 'demo' };
  const runtime = { defaults: { phpVersion: '8.4', joomlaVersion: liveSite.joomlaVersion } };
  assert.equal(allowedSiteSelection(liveSite, siteFeatures, runtime, catalog), false);
  assert.equal(allowedSiteSelection({ ...liveSite, deployId: 'demo' }, siteFeatures, runtime, catalog), true);
  assert.equal(allowedSiteSelection({ ...liveSite, deployId: 'demo', phpVersion: '8.5' }, siteFeatures, runtime, catalog), false);
});

test('a Joomla 5-only fork retains its installed patch and isolates a conflicting saved key', () => {
  const profile = { phpVersion: false, joomlaVersion: false, deployments: false };
  const runtime = { defaults: { phpVersion: '8.4', joomlaVersion: '6.2.1' },
    joomla: [{ version: '6.2.1', php: ['8.4'] }, { version: '5.4.10', php: ['8.4'] }] };
  const catalog = { default: 'my-demo', deploys: [{ id: 'my-demo', joomla: ['5'] }] };
  const saved = { deployId: 'my-demo', joomlaVersion: '5.4.9', phpVersion: '8.4', storageKey: 'demo' };
  assert.equal(allowedSiteSelection(saved, profile, runtime, catalog), true);
  assert.equal(siteStorageKey('demo', { demo: saved }, profile, runtime, catalog), 'demo');
  const incompatible = { demo: { ...saved, phpVersion: '8.5' } };
  assert.notEqual(siteStorageKey('demo', incompatible, profile, runtime, catalog), 'demo');
  assert.equal(incompatible.demo.phpVersion, '8.5');
});
