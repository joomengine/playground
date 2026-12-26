import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium, firefox } from 'playwright';
import { createLiveWorker } from '../services/live-worker/local.mjs';
import { createStaticServer } from './server.mjs';

// Local STUN Binding response so CI can use real WebRTC on isolated loopback.
async function bindingFixture(t) {
  const socket = createSocket('udp4');
  socket.on('message', (request, peer) => {
    if (peer.address !== '127.0.0.1' || request.length < 20 || request.readUInt16BE(0) !== 1
        || request.readUInt32BE(4) !== 0x2112a442) return;
    const reply = Buffer.alloc(32);
    reply.writeUInt16BE(0x101, 0);
    reply.writeUInt16BE(12, 2);
    request.copy(reply, 4, 4, 20);
    reply.writeUInt16BE(0x20, 20);
    reply.writeUInt16BE(8, 22);
    reply.writeUInt16BE(1, 24);
    reply.writeUInt16BE(peer.port ^ 0x2112, 26);
    reply.writeUInt32BE(0x7f000001 ^ 0x2112a442, 28);
    socket.send(reply, peer.port, peer.address);
  });
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, '127.0.0.1', resolve);
  });
  t.after(() => socket.close());
  return 'stun:127.0.0.1:' + socket.address().port;
}

async function fixture(t, name) {
  const mf = createLiveWorker();
  t.after(() => mf.dispose());
  const endpoint = (await mf.ready).origin;
  const config = { endpoint, enabled: true, iceServers: [{ urls: await bindingFixture(t) }] };
  const server = await createStaticServer({ directory: fileURLToPath(new URL('../', import.meta.url)), fixtures: {
    'config/live.json': () => JSON.stringify(config),
    // Mount the real toolbar and dialog without the separate Joomla deployment.
    'src/app.mjs': `
      import { initializeLocale } from './i18n.mjs';
      import { observeIcons } from './icons.mjs';
      import { mountPresenter } from './live/presenter.mjs';
      await initializeLocale();
      observeIcons(document);
      document.querySelector('#live-dialog [data-close-dialog]').onclick = () => document.querySelector('#live-dialog').close();
      await mountPresenter({ baseURL: new URL('../', import.meta.url), openDialog: id => document.getElementById(id).showModal() });
      document.documentElement.dataset.mounted = 'true';
    `,
  } });
  t.after(() => server.close());
  const browser = await { chromium, firefox }[name].launch({
    executablePath: process.env[`PLAYGROUND_${name.toUpperCase()}_EXECUTABLE`] || undefined,
    ...(name === 'chromium' ? { args: ['--allow-loopback-in-peer-connection',
      '--force-webrtc-ip-handling-policy=default_public_interface_only'] }
      : { firefoxUserPrefs: { 'media.peerconnection.ice.loopback': true } }),
  });
  t.after(() => browser.close());
  const errors = [];
  async function open() {
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    page.on('pageerror', error => errors.push(error.message));
    return page;
  }
  return { open, config, url: server.url, errors };
}

for (const name of (process.env.PLAYGROUND_BROWSERS || 'chromium,firefox').split(',')) {
  test(`${name}: watch-only presentations handle disabled forks, expired links and rejected screen capture`, { timeout: 60_000 }, async t => {
    const { open, config, url, errors } = await fixture(t, name);
    const page = await open();
    await page.goto(url + 'live.html#bad');
    await page.getByText('This invitation is invalid or has expired.').waitFor();
    assert.equal(page.url(), url + 'live.html');
    config.enabled = false;
    await page.goto(url + 'live.html?test#' + 'a'.repeat(32) + '.' + 'b'.repeat(64));
    await page.getByText('Live presentations are unavailable.').waitFor();
    await page.goto(url);
    await page.waitForSelector('html[data-mounted]');
    assert.ok(await page.isHidden('#live-button'));
    config.enabled = true;
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => { throw new Error('Denied'); } });
    });
    await page.reload();
    await page.click('#live-button');
    await page.click('#live-start');
    await page.getByText('Screen sharing was cancelled or blocked.').waitFor();
    assert.ok(await page.isHidden('#live-controls'));
    assert.deepEqual(errors, []);
  });

  test(`${name}: two viewers receive real WebRTC video through a local Live Worker signaling room`, { timeout: 90_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open();
    await host.addInitScript(() => {
      // Retain the native connections for sender assertions without changing their behavior.
      window.connections = [];
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(config) { super(config); window.connections.push(this); }
      };
      // Substitute only user-owned hardware and the OS picker. No camera, microphone or desktop is accessed.
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async link => { window.invite = link; } } });
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async options => {
        if (options.audio !== false) throw new Error('Unexpected display audio');
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        let x = 0;
        window.draw = setInterval(() => {
          context.fillStyle = '#197247';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = '#fff';
          context.fillRect(x++ % 290, 0, 10, 10);
        }, 70);
        const stream = canvas.captureStream(15);
        window.displayTrack = stream.getVideoTracks()[0];
        return stream;
      } });
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async options => {
        if (options.video !== false || !options.audio) throw new Error('Unexpected camera');
        window.context = new AudioContext();
        const output = window.context.createMediaStreamDestination();
        const source = window.context.createOscillator();
        const volume = window.context.createGain();
        volume.gain.value = 0.05;
        source.connect(volume).connect(output);
        source.start();
        // Headless Firefox with no audio sink may keep this promise pending indefinitely.
        void window.context.resume();
        window.micTrack = output.stream.getAudioTracks()[0];
        return output.stream;
      } });
    });
    await host.goto(url + '?start=0&secret=never-share#deploy=private');
    await host.click('#live-button');
    await host.click('#live-start');
    await host.click('#live-copy');
    const link = await host.evaluate(() => window.invite);
    assert.equal(link.split('#')[0], url + 'live.html');
    assert.match(new URL(link).hash, /^#[a-f0-9]{32}\.[a-f0-9]{64}$/);
    assert.equal(await host.evaluate(() => window.micTrack), undefined);
    await host.click('#live-dialog [data-close-dialog]');
    const watchers = [await open(), await open()];
    for (const page of watchers) {
      const requests = [];
      page.on('request', r => requests.push(r.url()));
      await page.addInitScript(() => {
        for (const key of ['getUserMedia', 'getDisplayMedia']) Object.defineProperty(navigator.mediaDevices, key,
          { value: () => { window.mediaRequested = true; throw new Error('Viewer may not capture'); } });
      });
      await page.goto(link);
      await page.waitForFunction(() => document.querySelector('video').videoWidth > 0, null, { timeout: 25_000 });
      assert.ok(await page.evaluate(() => !window.mediaRequested && document.querySelector('video').muted));
      assert.equal(page.url(), url + 'live.html');
      assert.ok(!requests.some(r => /(?:__site|app\.mjs|\.wasm|manifest\.json|#)/.test(r)));
    }
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '2');
    await host.click('#live-mute');
    await host.waitForSelector('#live-mute[aria-pressed=true]');
    assert.deepEqual(await host.evaluate(() => window.connections.map(pc =>
      pc.getSenders().some(sender => sender.track === window.micTrack))), [true, true]);
    for (const page of watchers) {
      assert.equal(await page.evaluate(() => document.querySelector('video').srcObject.getAudioTracks().length), 1);
    }
    // Chromium provides an audio clock without a physical output. Check decoded samples there too.
    if (name === 'chromium') await watchers[0].evaluate(() => {
      document.querySelector('#sound').addEventListener('click', () => {
        const context = window.audioContext = new AudioContext();
        const input = context.createMediaStreamSource(document.querySelector('video').srcObject);
        const analyser = window.analyser = context.createAnalyser();
        input.connect(analyser);
        void context.resume();
      }, { once: true });
    });
    await watchers[0].click('#sound');
    assert.ok(await watchers[0].evaluate(() => !document.querySelector('video').muted));
    if (name === 'chromium') await watchers[0].waitForFunction(() => {
      const samples = new Float32Array(window.analyser.fftSize);
      window.analyser.getFloatTimeDomainData(samples);
      return samples.some(value => Math.abs(value) > 0.005);
    });
    await host.click('#live-mute');
    await host.waitForFunction(() => window.micTrack.readyState === 'ended');
    await host.waitForFunction(() => window.connections.every(pc =>
      pc.getSenders().every(sender => sender.track !== window.micTrack)));
    await watchers[1].click('#leave');
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '1');
    await host.click('#live-end');
    await watchers[0].getByText('The presentation has ended.').waitFor();
    assert.equal(await host.evaluate(() => window.displayTrack.readyState), 'ended');
    await watchers[1].goto(link);
    await watchers[1].getByText('This invitation is invalid or has expired.').waitFor();
    assert.deepEqual(errors, []);
  });
}
