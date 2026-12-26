import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadLiveConfiguration, normalizeLiveConfiguration, normalizeLiveSettings } from '../src/live-config.mjs';
import { resolveLiveConfiguration } from '../scripts/live-config.mjs';
import { siteFeatureStyles } from '../src/site-features.mjs';

const production = JSON.parse(await readFile(new URL('../config/live.json', import.meta.url)));
const staging = JSON.parse(await readFile(new URL('../config/live.staging.json', import.meta.url)));
const dedicated = 'https://live.example.org';
const iceServers = [{ urls: ['stun:ice.example.org:3478', 'stun:[2001:db8::2]:3478'] }];

test('Live inherits the selected deployment and supports independent fork and environment overrides', () => {
  assert.deepEqual(resolveLiveConfiguration(production, {}, {}), production);
  assert.deepEqual(resolveLiveConfiguration(staging, {}, {}), staging);
  assert.equal(staging.enabled, false);
  assert.equal(staging.endpoint, null);
  assert.equal(production.enabled, true);
  const profile = { live: { endpoint: dedicated + '/', iceServers } };
  assert.deepEqual(resolveLiveConfiguration(staging, profile, {}), { enabled: true, endpoint: dedicated, iceServers });
  assert.deepEqual(resolveLiveConfiguration(production, profile, {
    PLAYGROUND_LIVE_ENABLED: 'false', PLAYGROUND_LIVE_ENDPOINT: 'https://other.example.org',
    PLAYGROUND_LIVE_ICE_SERVERS: 'null',
  }), { enabled: false, endpoint: 'https://other.example.org', iceServers: null });
  assert.deepEqual(resolveLiveConfiguration(production, {}, { PLAYGROUND_LIVE_ICE_SERVERS: '[]' }).iceServers, []);
  assert.deepEqual(resolveLiveConfiguration(production, {}, { PLAYGROUND_LIVE_ICE_SERVERS: JSON.stringify(iceServers) }).iceServers, iceServers);
  assert.equal(resolveLiveConfiguration(production, { features: { live: false } }, { PLAYGROUND_LIVE_ENABLED: 'true' }).enabled, false);
  assert.match(siteFeatureStyles({ live: false }), /#live-button, #live-dialog, #live-controls/);
  assert.doesNotMatch(siteFeatureStyles({ share: false }), /#live-button/);
});

test('public profiles permit HTTPS origins and local development, rejecting paths, credentials and relay secrets', () => {
  for (const endpoint of [dedicated, 'http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787']) {
    assert.equal(normalizeLiveSettings({ endpoint }).endpoint, endpoint);
  }
  for (const endpoint of ['http://live.example.org', 'ws://localhost', 'https://host/path', 'https://a:b@host',
    'https://host/?token=secret', 'https://host/#private', 'https://host\\admin', 'https://', null, '']) {
    assert.throws(() => normalizeLiveSettings({ endpoint }), /Live endpoint/);
  }
  for (const invalid of ['turn:host', 'turns:host', 'stun:host:99999', 'stun:host:0', 'stun:user@host',
    'stun:host?token=secret', 'stun://host', 'stun:', [], ['stun:host', 'turn:host'], null]) {
    assert.throws(() => normalizeLiveSettings({ iceServers: [{ urls: invalid }] }), /public stun/);
  }
  assert.throws(() => normalizeLiveConfiguration({ ...production, iceServers: [{ urls: 'stun:host', username: 'private' }] }), /Live setting/);
  for (const environment of [{ PLAYGROUND_LIVE_ENABLED: '1' }, { PLAYGROUND_LIVE_ICE_SERVERS: 'bad-json' },
    { PLAYGROUND_LIVE_ICE_SERVERS: '[{"urls":"turn:host","credential":"private"}]' }]) {
    assert.throws(() => resolveLiveConfiguration(production, {}, environment), error => !error.message.includes('private'));
  }
});

test('presenter and viewer load the same project-local configuration and fail closed when unavailable', async () => {
  for (const base of ['https://demo.example.org/project/', 'https://demo.example.org/project/live.html#invite']) {
    assert.deepEqual(await loadLiveConfiguration(base, async (url, init) => {
      assert.equal(url.href, 'https://demo.example.org/project/config/live.json');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      return Response.json(production);
    }), production);
  }
  for (const fetcher of [() => { throw new Error('offline'); }, () => new Response('', { status: 404 }),
    () => new Response('not JSON'), () => Response.json({ ...production, endpoint: 'http://external.example.org' }),
    () => Response.json({ endpoint: dedicated }), () => Response.json({ ...production, extra: true })]) {
    assert.deepEqual(await loadLiveConfiguration('https://demo.example.org/', fetcher), staging);
  }
});
