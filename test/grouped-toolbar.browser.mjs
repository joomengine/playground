import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright';
import { groupedToolbarShell } from '../scripts/site-build.mjs';
import { siteFeatureStyles } from '../src/site-features.mjs';
import { createStaticServer } from './server.mjs';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const directory = fileURLToPath(new URL('../', import.meta.url));
const extension = { name: 'Shop', deploy: 'shop', index: 0, sha256: 'b'.repeat(64), url: 'https://publisher.example/shop.zip' };
const catalog = {
  'assets/manifest.json': JSON.stringify({ php: [{ version: '8.4' }], joomla: [{ version: '6.2.0', php: ['8.4'] }],
    defaults: { phpVersion: '8.4', joomlaVersion: '6.2.0' } }),
  'assets/version-catalog.json': JSON.stringify({ schemaVersion: 1, generatedAt: '2026-11-01T00:00:00Z', joomla: [], jcb: [], errors: [] }),
  'deploys/catalog.json': JSON.stringify({ schemaVersion: 1, default: 'shop', jcbPackages: {},
    deploys: [{ id: 'shop', title: 'Shop', file: './shop.json', joomla: ['6'] }] }),
  'deploys/shop.json': JSON.stringify({ schemaVersion: 1, id: 'shop', title: 'Shop', joomla: ['6'],
    configuration: { siteName: 'Shop', extensions: [{ sha256: extension.sha256, url: `../assets/packages/${extension.sha256}.zip` }] } }),
  'config/live.json': JSON.stringify({ enabled: true, endpoint: 'https://live.example', iceServers: [] }),
};

// Exercise the shipped shell and its real event handlers without installing Joomla.
async function openShell(t, browserName, grouped, profile) {
  let shell = grouped ? groupedToolbarShell(html) : html;
  if (profile) {
    shell = shell.replace('</head>', () => `<style>${siteFeatureStyles(profile.features)}</style>
      <script type="application/json" id="playground-site">${JSON.stringify(profile)}</script></head>`)
      .replace('</nav>', '<a id="publisher-guide" href="/guide">Shop guide</a></nav>');
  }
  const server = await createStaticServer({ directory, fixtures: { ...catalog, '': shell } });
  t.after(() => server.close());
  const executablePath = process.env[`PLAYGROUND_${browserName.toUpperCase()}_EXECUTABLE`];
  const browser = await { chromium, firefox }[browserName].launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ colorScheme: 'light', viewport: { width: 1241, height: 694 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(`${server.url}?start=0`);
  await page.locator('#embedded-launch:enabled').waitFor();
  return page;
}

async function assertVisible(page, ids) {
  for (const id of ids) {
    const control = page.locator('#' + id);
    assert.equal(await control.count(), 1, `One #${id} control`);
    assert.ok(await control.isVisible(), `#${id} should be visible`);
  }
}

async function checkDialog(page, trigger, action, dialog) {
  await page.locator(action).click();
  await page.locator(dialog + '[open]').waitFor();
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false', 'An action closes its menu');
  await page.keyboard.press('Escape');
  await page.locator(dialog).waitFor({ state: 'hidden' });
}

for (const engine of (process.env.PLAYGROUND_BROWSERS || 'chromium,firefox').split(',')) {
  test(`Grouped toolbar keeps the original actions, dialogs and focus controls (${engine})`, { timeout: 60_000 }, async t => {
    const page = await openShell(t, engine, true);
    const project = page.locator('#toolbar-project');
    const tools = page.locator('#toolbar-tools');
    const share = page.locator('#toolbar-share');
    await assertVisible(page, ['nav-site', 'nav-admin', 'theme-toggle', 'settings-toggle', 'focus-header-button']);
    assert.ok(await page.locator('#deploy-editor-button').isHidden());
    await project.press('Enter');
    await assertVisible(page, ['deploy-editor-button', 'save-button']);
    assert.equal(await page.locator('.repository-links a:visible').count(), 2);
    await page.keyboard.press('Escape');
    assert.equal(await project.getAttribute('aria-expanded'), 'false');
    assert.ok(await project.evaluate(button => button === document.activeElement));
    await project.click();
    await checkDialog(page, project, '#deploy-editor-button', '#deploy-dialog');
    await tools.click();
    await assertVisible(page, ['code-button', 'database-button', 'mail-button', 'credentials-button', 'php-settings-button']);
    assert.ok(await page.locator('#code-button').isDisabled(), 'Code stays unavailable before launch');
    assert.ok(await page.locator('#deploy-editor-button').isHidden());
    await checkDialog(page, tools, '#php-settings-button', '#php-dialog');
    await share.click();
    await page.locator('#live-button').waitFor();
    await assertVisible(page, ['share-button', 'live-button']);
    await checkDialog(page, share, '#live-button', '#live-dialog');
    await share.click();
    await checkDialog(page, share, '#share-button', '#share-dialog');
    assert.equal(await page.locator('#settings-toggle').getAttribute('aria-label'), 'Quick settings');
    await page.locator('#settings-toggle').click();
    await assertVisible(page, ['reset-button', 'backup-button', 'upload-site-button', 'php-version']);
    await page.locator('#settings-toggle').click();
    const theme = page.locator('#theme-toggle');
    assert.equal(await theme.getAttribute('data-icon'), 'theme-light');
    await theme.click();
    assert.equal(await theme.getAttribute('data-icon'), 'theme-dark');
    await page.locator('#focus-header-button').click();
    assert.ok(await page.locator('#site-header').isHidden());
    await assertVisible(page, ['focus-restore-top', 'focus-restore-bottom']);
    await page.locator('#focus-restore-top').click({ position: { x: 3, y: 3 } });
    assert.ok(await project.isVisible());
    assert.equal(await theme.getAttribute('data-icon'), 'theme-dark');

    // Longer translated labels must not push the controls onto an extra row.
    await page.setViewportSize({ width: 940, height: 740 });
    await page.goto(new URL('?start=0&uiLanguage=de', page.url()).href);
    await page.locator('#embedded-launch:enabled').waitFor();
    assert.equal(await tools.getAttribute('aria-label'), 'Werkzeuge');
    const title = await project.boundingBox();
    const menu = await tools.boundingBox();
    assert.ok(menu.y < title.y + title.height && title.y < menu.y + menu.height);
    await project.press('ArrowDown');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'deploy-editor-button');
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 360, height: 740 });
    for (const trigger of [project, tools, share]) {
      await trigger.click();
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      const panel = page.locator('#' + (await trigger.getAttribute('aria-controls')));
      await panel.waitFor();
      const box = await panel.boundingBox();
      for (const label of await panel.locator('.je-action-label:visible').all()) {
        assert.ok(await label.evaluate(node => node.offsetWidth > 1 && getComputedStyle(node).clipPath === 'none'),
          'Every menu action has a readable label on a phone');
      }
      assert.ok(box.x >= -1 && box.x + box.width <= page.viewportSize().width + 1, 'Open menu fits a phone');
      assert.ok(await page.locator('#site-header').evaluate(node => node.scrollWidth <= innerWidth + 1));
      await page.keyboard.press('Escape');
    }
  });

  test(`Opt-in forks can keep Live without Share (${engine})`, { timeout: 60_000 }, async t => {
    const page = await openShell(t, engine, true, {
      defaults: { toolbarLayout: 'grouped' }, features: { share: false },
    });
    const share = page.locator('#toolbar-share');
    await share.click();
    assert.ok(await page.locator('#share-button').isHidden());
    await checkDialog(page, share, '#live-button', '#live-dialog');
  });

  test(`Opt-in forks with no header retain their dashboard actions (${engine})`, { timeout: 60_000 }, async t => {
    const page = await openShell(t, engine, true, {
      defaults: { toolbarLayout: 'grouped', toolbarReset: true }, features: { header: false },
    });
    assert.ok(await page.locator('#site-header').isHidden());
    assert.equal(await page.locator('#settings :is(#reset-button, #save-button, #php-settings-button, #credentials-button)').count(), 4);
  });

  for (const grouped of [false, true]) {
    test(`${grouped ? 'Opt-in' : 'Classic'} forks retain their own controls and feature flags (${engine})`, { timeout: 60_000 }, async t => {
      const page = await openShell(t, engine, grouped, {
        defaults: { toolbarReset: true, ...(grouped ? { toolbarLayout: 'grouped' } : {}) },
        features: { download: false, theme: false, settings: false, repositoryLinks: false, live: false, share: false,
          editor: false, database: false, mail: false },
        extensionDownloads: { placement: 'both', extensions: [extension] },
      });
      await assertVisible(page, ['nav-admin', 'reset-button', 'publisher-guide']);
      assert.equal(await page.locator('#nav-admin + #reset-button').count(), 1);
      assert.equal(await page.locator('.header-actions #publisher-guide').getAttribute('href'), '/guide');
      for (const location of ['toolbar', 'footer']) {
        const link = page.locator('.extension-download-' + location);
        assert.ok(await link.isVisible());
        assert.equal(await link.getAttribute('href'), extension.url);
      }
      if (grouped) await page.locator('#toolbar-project').click();
      else assert.equal(await page.locator('.header-actions > #deploy-editor-button').count(), 1);
      await assertVisible(page, ['deploy-editor-button']);
      assert.equal(await page.locator('#settings :is(#save-button, #php-settings-button, #credentials-button)').count(), 3);
      for (const selector of ['#theme-toggle', '#settings-toggle', '#save-button', '#php-settings-button', '#download-dialog-button',
        '.repository-links', '#toolbar-tools', '#toolbar-share', '#live-button']) {
        assert.ok(await page.locator(selector).isHidden(), `Publisher excluded ${selector}`);
      }
    });
  }
}
