import { selectDeploymentRuntime } from './deployment-compatibility.mjs';

// Forks can opt out of these parts of the surrounding Playground. A required
// entry remains available in every supported profile, including a chromeless one.
const features = {
  header: '#site-header, #focus-restore-top',
  footer: '#site-footer, #focus-restore-bottom',
  focusMode: '.chrome-toggle, .focus-restore',
  settings: '#settings, #settings-toggle, #editor-runtime-button',
  deployments: '.deploy-field, #deploy-editor-button, #deploy-dialog, #welcome-configure, #error-configure, #capture-deployment-data, #save-button, #deploy-description, #share-export-config',
  editor: '#code-button, #code-refresh-button',
  database: '#database-button',
  mail: '#mail-button, #mail-dialog',
  phpSettings: '#php-settings-button, #php-dialog',
  phpVersion: '.field:has(> #php-version)',
  joomlaVersion: '.field:has(> #joomla-version)',
  jcbVersion: '.field:has(> #jcb-version)',
  siteLanguage: '.field:has(#language)',
  share: '#share-button, #share-dialog',
  live: '#live-button, #live-dialog, #live-controls, #live-dock',
  backups: '#backup-button, #local-images-button, #backups-panel',
  savedSites: '#legacy-sites, #recover-button',
  upload: '#upload-site-button',
  download: '#download-dialog-button, #download-dialog, #backups-download-fallback, [data-backup-action="download"]',
  navigation: '.site-navigation, #go-administrator',
  credentials: '#credentials-button, #credentials-dialog',
  lifecycle: '#reset-button, #restart-button, #close-button, #error-reset-button, #repair-button',
  activity: '#activity-dock, #error-technical-details',
  autoLaunch: '#launch-countdown, #dashboard-countdown',
  launchMedia: '.launch-scene .rocket-window',
  theme: '#theme-toggle',
  interfaceLanguage: '.interface-language',
  repositoryLinks: '.repository-links',
  guides: '.footer-tools a:not(.extension-download-footer)',
  credits: { required: true },
};

function settingsObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${name} must be an object.`);
  return value;
}

export function normalizeSiteFeatures(input = {}) {
  const result = {};
  for (const [key, value] of Object.entries(settingsObject(input, 'Site features'))) {
    if (!Object.hasOwn(features, key)) throw new TypeError(`Unknown site feature: ${key}.`);
    if (typeof value !== 'boolean') throw new TypeError(`Site feature ${key} must be true or false.`);
    if (features[key].required && !value) throw new TypeError(`The ${key} feature is required.`);
    result[key] = value;
  }
  return result;
}

export function normalizeSiteDefaults(input = {}) {
  const result = {};
  for (const [key, value] of Object.entries(settingsObject(input, 'Site defaults'))) {
    if (key === 'phpVersion') {
      if (typeof value !== 'string' || !/^\d+\.\d+$/.test(value)) throw new TypeError('defaults.phpVersion must be a PHP minor version such as "8.4".');
    } else if (key === 'toolbarLayout') {
      if (!['classic', 'grouped'].includes(value)) throw new TypeError('defaults.toolbarLayout must be "classic" or "grouped".');
    } else if (key === 'immediate' || key === 'toolbarReset') {
      if (typeof value !== 'boolean') throw new TypeError(`defaults.${key} must be a boolean.`);
    } else {
      throw new TypeError(`Unknown site default: ${key}.`);
    }
    result[key] = value;
  }
  return result;
}

/** Emitted in the document head: no loading flash and dynamic controls stay hidden. */
export function siteFeatureStyles(config = {}) {
  const hidden = Object.entries(normalizeSiteFeatures(config)).filter(([, enabled]) => !enabled).map(([key]) => features[key]);
  return hidden.length ? `${hidden.join(',\n')} { display: none !important; }` : '';
}

/** Strip unavailable URL inputs before parsing or fetching any external recipe. */
export function siteLaunchURL(value, config) {
  const url = new URL(value);
  if (config.deployments === false) {
    url.hash = '';
    const allowed = ['start', 'immediate', 'toolbar', 'hideToolbar', 'view', 'php', 'joomla', 'jcb', 'language'];
    for (const name of [...url.searchParams.keys()]) if (!allowed.includes(name)) url.searchParams.delete(name);
  }
  for (const [feature, names] of Object.entries({
    phpVersion: ['php'], joomlaVersion: ['joomla'], jcbVersion: ['jcb'], siteLanguage: ['language'], focusMode: ['toolbar', 'hideToolbar'],
  })) {
    if (config[feature] === false) for (const name of names) url.searchParams.delete(name);
  }
  return url;
}

/** A shared document inherits the site's locked runtime and settings. */
export function siteSharedConfiguration(input, config) {
  const disabledFields = {
    joomlaVersion: ['joomlaVersion', 'joomlaPackage'], phpVersion: ['phpVersion'],
    jcbVersion: ['jcbVersion', 'jcbPackage'], phpSettings: ['phpSettings'], siteLanguage: ['language'], focusMode: ['hideToolbar'],
  };
  const omit = Object.entries(disabledFields).filter(([feature]) => config[feature] === false).flatMap(([, names]) => names);
  if (!omit.length) return input;
  const filtered = { ...input };
  for (const key of omit) delete filtered[key];
  if (filtered.deploymentRecipe) {
    const configuration = { ...filtered.deploymentRecipe.configuration };
    for (const key of omit) delete configuration[key];
    filtered.deploymentRecipe = { ...filtered.deploymentRecipe, configuration };
  }
  return filtered;
}

/** Initial selection, reset and saved-site compatibility use the same recipe and PHP constraints. */
export function siteRuntimeSelection(recipe, catalog, config, requested) {
  if (config.phpVersion !== false) return selectDeploymentRuntime(recipe, catalog, requested);
  const fixed = catalog.defaults.phpVersion;
  const joomla = catalog.joomla.map(release => ({ ...release, php: release.php.filter(version => version === fixed) }));
  return selectDeploymentRuntime(recipe, { ...catalog, joomla }, requested);
}

/** Keep compatible workspaces on their installed Joomla patch as the catalog advances. */
export function allowedSiteSelection(site, config, catalog, deployCatalog) {
  if (!site) return false;
  if (config.phpVersion === false && site.phpVersion !== catalog.defaults.phpVersion) return false;
  if (config.joomlaVersion !== false && config.deployments !== false) return true;
  const major = site.joomlaVersion?.split('.')[0];
  const defaultMajor = catalog.defaults.joomlaVersion.split('.')[0];
  const defaultId = deployCatalog.defaultsByJoomla?.[defaultMajor] ?? deployCatalog.default;
  const selectedId = deployCatalog.defaultsByJoomla?.[major] ?? deployCatalog.default;
  if (config.deployments === false) {
    if (site.deploymentRecipe || site.restoredSite) return false;
    if (site.deployId !== defaultId && (config.joomlaVersion === false || site.deployId !== selectedId)) return false;
  }
  if (config.joomlaVersion === false || (config.deployments === false && site.deployId !== selectedId)) {
    const recipe = deployCatalog.deploys?.find(entry => entry.id === site.deployId) ?? site.deploymentRecipe;
    if (!recipe) return false;
    try { return siteRuntimeSelection(recipe, catalog, config).joomlaVersion.split('.')[0] === major; }
    catch { return false; } // A previous recipe may no longer have an installable runtime.
  }
  return true;
}

/** Never reuse the live storage key of a site excluded by this distribution's settings. */
export function siteStorageKey(key, sites, config, catalog, deployCatalog) {
  if (!Object.hasOwn(sites, key) || allowedSiteSelection(sites[key], config, catalog, deployCatalog)) return key;
  return `${key.slice(0, 22)}-site-${crypto.randomUUID()}`;
}
