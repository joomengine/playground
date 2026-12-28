import { decorateAction } from './icons.mjs';
import { t } from './i18n.mjs';

const byId = id => document.getElementById(id);

function label(key) {
  const text = document.createElement('span');
  text.dataset.i18n = key;
  text.textContent = t(key);
  return text;
}

/** Reuse the shell's own controls, including their state, translations and listeners.
 * Only the explicitly selected layout moves controls out of the dashboard. */
export function mountGroupedToolbar({ features, setDrawer, pauseAutomaticLaunch }) {
  if (document.documentElement.dataset.toolbarLayout !== 'grouped' || features.header === false) return;
  const header = byId('site-header');
  const settings = byId('settings');
  const toggle = byId('settings-toggle');
  const enabled = name => features[name] !== false;
  let current;

  function close(restore = false) {
    if (!current) return;
    current.panel.hidden = true;
    current.trigger.setAttribute('aria-expanded', 'false');
    if (restore) current.trigger.focus({ preventScroll: true });
    current = null;
  }

  function disclosure(name, before, key, icon) {
    const group = document.createElement('div');
    group.className = 'toolbar-group';
    const trigger = document.createElement('button');
    trigger.id = 'toolbar-' + name;
    trigger.type = 'button';
    trigger.className = 'tool-button toolbar-trigger';
    if (key) {
      trigger.append(label(key));
      trigger.dataset.i18nAriaLabel = trigger.dataset.i18nTitle = key;
      decorateAction(trigger, icon);
    }
    const panel = document.createElement('div');
    panel.id = trigger.id + '-panel';
    panel.className = 'toolbar-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', trigger.id);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', panel.id);
    group.append(trigger, panel);
    before.before(group);

    function open() {
      close();
      if (!settings.hidden) setDrawer(false);
      pauseAutomaticLaunch();
      current = { group, trigger, panel };
      trigger.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
    }
    trigger.addEventListener('click', () => panel.hidden ? open() : close());
    // Restore focus before opening a dialog so its native return target is visible.
    panel.addEventListener('click', event => {
      if (event.target.closest('button:enabled, a[href]')) close(true);
    }, true);
    group.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (panel.hidden) open();
      const choices = [...panel.querySelectorAll('button:enabled, a[href]')].filter(node => node.getClientRects().length);
      if (!choices.length) return;
      const index = choices.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? -1 :
        event.key === 'ArrowUp' ? (index < 0 ? -1 : index - 1) : (index + 1) % choices.length;
      choices.at(next)?.focus();
    });
    return { group, trigger, panel };
  }

  const status = header.querySelector('.flight-status');
  if (enabled('deployments') || enabled('repositoryLinks')) {
    const project = disclosure('project', status);
    project.group.classList.add('toolbar-identity');
    project.trigger.classList.add('flight-status');
    const identity = document.createElement('span');
    const state = document.createElement('span');
    state.className = 'toolbar-status';
    state.append(byId('preview-dot'), byId('save-state'));
    identity.append(byId('preview-label'), state);
    project.trigger.append(identity);
    status.remove();
    const caption = label('app.name');
    caption.className = 'toolbar-caption';
    project.panel.append(caption);
    if (enabled('deployments')) {
      const deployment = byId('deploy-editor-button');
      deployment.classList.remove('accent');
      project.panel.append(deployment);
      if (enabled('settings')) {
        const save = byId('save-button');
        save.querySelector('.je-action-label').dataset.i18n = save.dataset.i18nAriaLabel = 'action.saveConfiguration';
        project.panel.append(save);
      }
    }
    if (enabled('repositoryLinks')) project.panel.append(header.querySelector('.repository-links'));
  }

  const primary = ['editor', 'database', 'mail'].some(enabled);
  const secondary = enabled('settings') && (enabled('credentials') || enabled('phpSettings'));
  if (primary || secondary) {
    const tools = disclosure('tools', byId('theme-toggle'), 'label.tools', 'tools');
    byId('database-button').querySelector('.je-action-label').dataset.i18n = 'database.title';
    tools.panel.append(byId('code-button'), byId('database-button'), byId('mail-button'));
    if (primary && secondary) tools.panel.append(document.createElement('hr'));
    if (secondary) tools.panel.append(byId('credentials-button'), byId('php-settings-button'));
  }

  if (enabled('share') || enabled('live')) {
    const share = disclosure('share', byId('theme-toggle'), 'action.share', 'share-site');
    const link = byId('share-button');
    link.querySelector('.je-action-label').dataset.i18n = link.dataset.i18nAriaLabel = link.dataset.i18nTitle = 'title.share';
    const live = byId('live-button');
    share.panel.append(link, live);
    if (!enabled('share')) {
      // The presenter is enabled asynchronously, after checking the relay config.
      const sync = () => { share.group.hidden = live.hidden; };
      new MutationObserver(sync).observe(live, { attributes: true, attributeFilter: ['hidden'] });
      sync();
    }
  }

  if (enabled('settings')) {
    decorateAction(byId('capture-deployment-data'), 'copy');
    toggle.classList.remove('expand-button');
    toggle.dataset.iconOnly = 'true';
    decorateAction(toggle, 'quick-settings');
    const heading = document.createElement('div');
    heading.className = 'toolbar-settings-heading';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'tool-button';
    dismiss.dataset.i18nAriaLabel = dismiss.dataset.i18nTitle = 'action.close';
    dismiss.textContent = '×';
    dismiss.addEventListener('click', () => { setDrawer(false); toggle.focus(); });
    heading.append(label('label.quickSettings'), dismiss);
    settings.prepend(heading);
    const actions = byId('site-actions');
    byId('restart-button').before(byId('backup-button'), byId('capture-deployment-data'));
    if (actions.contains(byId('reset-button'))) actions.append(byId('reset-button'));
  }

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (current) close(true);
    else if (!settings.hidden) { setDrawer(false); toggle.focus(); }
  });
  function dismissOutside(event) {
    if (current && !current.group.contains(event.target)) close();
  }
  document.addEventListener('pointerdown', event => {
    dismissOutside(event);
    if (!settings.hidden && !toggle.contains(event.target) && !settings.contains(event.target)
      && !document.querySelector('dialog[open]')) setDrawer(false);
  }, true);
  document.addEventListener('focusin', dismissOutside);
  window.addEventListener('blur', () => close());
  return { close };
}
