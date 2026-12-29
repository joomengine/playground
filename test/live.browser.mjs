import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { existsSync } from 'node:fs';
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

async function fixture(t, name, { nativeTab = false } = {}) {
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
  const browser = nativeTab ? await chromium.launch({
    channel: 'chromium', args: ['--auto-accept-this-tab-capture'],
  }) : await { chromium, firefox }[name].launch({
    executablePath: process.env[`PLAYGROUND_${name.toUpperCase()}_EXECUTABLE`] || undefined,
    ...(name === 'chromium' ? { args: ['--allow-loopback-in-peer-connection',
      '--force-webrtc-ip-handling-policy=default_public_interface_only'] }
      : { firefoxUserPrefs: { 'media.peerconnection.ice.loopback': true } }),
  });
  t.after(() => browser.close());
  const errors = [];
  async function open(options) {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(15_000);
    page.on('pageerror', error => errors.push(error.message));
    return page;
  }
  return { open, config, url: server.url, errors };
}

async function returnToPlayground(page, url, button) {
  await page.click(button);
  await page.waitForSelector('html[data-mounted]');
  const landing = new URL(page.url());
  assert.equal(landing.origin + landing.pathname, url);
  assert.deepEqual(Object.fromEntries(landing.searchParams), { start: '0', from: 'live' });
  assert.equal(landing.hash, '');
}

async function installDevices(host) {
  await host.addInitScript(() => {
    // Retain the native connections for sender assertions without changing their behavior.
    window.connections = [];
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config) { super(config); window.connections.push(this); }
    };
    // Fail even on a blocked popup or Picture-in-Picture attempt.
    window.detachedPreview = false;
    window.open = () => { window.detachedPreview = true; return null; };
    Object.defineProperty(window, 'documentPictureInPicture', { value: {
      requestWindow: async () => { window.detachedPreview = true; throw new Error('Detached preview'); },
    } });
    // Substitute only user-owned hardware and the OS picker. No camera, microphone or desktop is accessed.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async link => { window.invite = link; } } });
    function videoStream(width, height, color) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = color || '#197247';
      context.fillRect(0, 0, width, height);
      const stream = canvas.captureStream(15);
      const [track] = stream.getVideoTracks();
      let x = 0;
      const timer = setInterval(() => {
        if (track.readyState === 'ended') return clearInterval(timer);
        if (!color && window.displayImage) context.drawImage(window.displayImage, 0, 0, width, height);
        else {
          context.fillStyle = color || '#197247';
          context.fillRect(0, 0, width, height);
        }
        context.fillStyle = '#fff';
        context.fillRect(x++ % width, 0, 10, 10);
      }, 70);
      return stream;
    }
    // Simulate a browser that can identify the selected tab, including in the
    // Firefox WebRTC tests. Native support is checked separately below.
    let capture;
    Object.defineProperty(navigator.mediaDevices, 'setCaptureHandleConfig', { value: config => { capture = config; } });
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async options => {
      if (options.audio !== false) throw new Error('Unexpected display audio');
      const stream = videoStream(640, 360);
      window.displayTrack = stream.getVideoTracks()[0];
      const settings = window.displayTrack.getSettings();
      window.displayTrack.getSettings = () => ({ ...settings, displaySurface: window.surface || 'browser' });
      window.displayTrack.getCaptureHandle = () => ({
        origin: location.origin, handle: window.otherTab ? 'different' : capture.handle,
      });
      return stream;
    } });
    window.requests = 0;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async options => {
      window.requests++;
      if (options.video && options.audio === false) {
        if (window.denyCamera) throw new DOMException('Denied', 'NotAllowedError');
        const stream = videoStream(160, 120, '#ff00ff');
        window.cameraTrack = stream.getVideoTracks()[0];
        return stream;
      }
      if (options.video !== false || !options.audio) throw new Error('Unexpected media request');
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
}

async function expectPreview(host, shape = 'round', size = 'medium', opacity = 85) {
  const frame = host.locator('#camera-position');
  await frame.waitFor();
  await host.waitForFunction(() => {
    const video = document.getElementById('live-camera-preview');
    return video?.videoWidth > 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  });
  assert.ok(await frame.evaluate(button => {
    const video = button.querySelector('#live-camera-preview');
    return video.muted && video.srcObject.getTracks()[0] === window.cameraTrack
      && getComputedStyle(video).objectFit === 'cover' && !window.detachedPreview;
  }));
  assert.deepEqual(await frame.evaluate(button => {
    const style = getComputedStyle(button);
    return [button.dataset.shape, button.dataset.size, Number(style.opacity), style.borderTopLeftRadius];
  }), [shape, size, opacity / 100, shape === 'round' ? '50%' : '14%']);
  assert.equal(host.context().pages().length, 1);
  assert.equal(await host.locator('#camera-allow, #camera-settings').count(), 0);
  assert.ok(await host.isHidden('#live-preview'));
}

// Feed actual presenter pixels to the simulated tab picker. The camera must
// reach viewers in that image alone, including after a move or a late join.
async function capturePresenter(host) {
  const image = await host.screenshot();
  await host.evaluate(async data => {
    const frame = new Image();
    frame.src = 'data:image/png;base64,' + data;
    await frame.decode();
    window.displayImage = frame;
  }, image.toString('base64'));
  const box = await host.locator('#camera-position').boundingBox();
  if (!box) return null;
  const { width, height } = host.viewportSize();
  return { x: box.x / width, y: box.y / height, w: box.width / width, h: box.height / height };
}

async function expectCameraInScreen(page, box) {
  await page.waitForFunction(expected => {
    const video = document.getElementById('picture');
    if (!video.videoWidth || video.srcObject.getVideoTracks().length !== 1) return false;
    const canvas = document.createElement('canvas');
    const w = canvas.width = 192, h = canvas.height = 108;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, w, h);
    const pixels = context.getImageData(0, 0, w, h).data;
    let count = 0;
    // Locate the synthetic magenta camera, allowing a few pixels for video compression.
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 155 || pixels[i + 1] > 90 || pixels[i + 2] < 155) continue;
      const x = (i / 4) % w, y = Math.floor(i / 4 / w);
      if (!expected || x < expected.x * w - 2 || x > (expected.x + expected.w) * w + 2
          || y < expected.y * h - 2 || y > (expected.y + expected.h) * h + 2) return false;
      count++;
    }
    return !expected || count > expected.w * w * expected.h * h * 0.4;
  }, box);
  assert.equal(await page.locator('video').count(), 1);
  assert.equal(await page.locator('#camera-menu, #camera-position, #camera-frame, #camera, #camera-allow').count(), 0);
  assert.ok(await page.evaluate(() => !window.mediaRequested));
}

async function dragToUpperLeft(page, selector) {
  const { x, y, width, height } = await page.locator(selector).boundingBox();
  const viewport = page.viewportSize();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(viewport.width * 0.24, viewport.height * 0.28, { steps: 5 });
  await page.mouse.up();
}

for (const name of (process.env.PLAYGROUND_BROWSERS || 'chromium,firefox').split(',')) {
  // The full Playwright Chromium build has a native current-tab picker. The
  // standalone headless shell used by some local runs has no display capture.
  if (name === 'chromium' && existsSync(chromium.executablePath())) {
    test('chromium: browser-issued capture handle identifies this tab and signals loss', { timeout: 60_000 }, async t => {
      const { open, url, errors } = await fixture(t, name, { nativeTab: true });
      const host = await open();
      await host.goto(url);
      await host.click('#live-button');
      await host.click('#live-start');
      await host.waitForSelector('#live-copy');
      const preview = host.locator('#live-preview');
      const track = await preview.evaluateHandle(video => video.srcObject.getVideoTracks()[0]);
      assert.equal(await track.evaluate(track => track.getSettings().displaySurface), 'browser');
      await host.evaluate(() => navigator.mediaDevices.setCaptureHandleConfig({}));
      await host.getByText('You can still watch here.', { exact: false }).waitFor();
      assert.equal(await track.evaluate(track => track.readyState), 'ended');
      assert.deepEqual(errors, []);
    });
  }

  test(`${name}: watch-only presentations handle disabled forks, expired links and rejected screen capture`, { timeout: 60_000 }, async t => {
    const { open, config, url, errors } = await fixture(t, name);
    const page = await open();
    await page.goto(url + 'live.html#bad');
    await page.getByText('This invitation is invalid or has expired.').waitFor();
    assert.equal(page.url(), url + 'live.html');
    await returnToPlayground(page, url, '#back');
    const link = url + 'live.html?test#' + 'a'.repeat(32) + '.' + 'b'.repeat(64);
    const offline = await open();
    await offline.addInitScript(() => {
      window.WebSocket = class { constructor() { throw new Error('Offline'); } };
    });
    await offline.goto(link);
    await offline.waitForSelector('#retry');
    await returnToPlayground(offline, url, '#back');
    config.enabled = false;
    await page.goto(link);
    await page.getByText('Live presentations are unavailable.').waitFor();
    await returnToPlayground(page, url, '#back');
    assert.ok(await page.isHidden('#live-button'));
    config.enabled = true;
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'setCaptureHandleConfig', { value: () => {} });
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => { throw new Error('Denied'); } });
    });
    await page.reload();
    await page.click('#live-button');
    await page.click('#live-start');
    await page.getByText('Screen sharing was cancelled or blocked.').waitFor();
    assert.ok(await page.isHidden('#live-controls'));
    assert.ok(await page.isHidden('#live-collapse'));
    assert.deepEqual(errors, []);
  });

  test(`${name}: reject unverified sources before signaling, retry and end on a tab change`, { timeout: 60_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open();
    let sockets = 0;
    host.on('websocket', () => sockets++);
    await host.goto(url);
    const cannotVerify = await host.evaluate(() => typeof navigator.mediaDevices.setCaptureHandleConfig !== 'function');
    if (cannotVerify) {
      await host.click('#live-button');
      await host.click('#live-start');
      await host.getByText('You can still watch here.', { exact: false }).waitFor();
      assert.equal(sockets, 0);
    }
    await installDevices(host);
    await host.reload();
    await host.click('#live-button');
    for (const source of ['window', 'monitor', 'otherTab']) {
      await host.evaluate(value => {
        window.otherTab = value === 'otherTab';
        window.surface = window.otherTab ? 'browser' : value;
        window.displayTrack = null;
      }, source);
      await host.click('#live-start');
      await host.waitForFunction(() => window.displayTrack?.readyState === 'ended');
      await host.getByText('You can still watch here.', { exact: false }).waitFor();
      assert.ok(await host.isHidden('#live-copy'));
      assert.equal(sockets, 0);
    }
    await host.evaluate(() => { window.otherTab = false; });
    await host.click('#live-start');
    await host.waitForSelector('#live-copy');
    assert.equal(sockets, 1);
    // Simulate a missed change notification. A new viewer must never receive
    // the changed source, even while the original capture track is still live.
    await host.click('#live-copy');
    const link = await host.evaluate(() => { window.otherTab = true; return window.invite; });
    const viewer = await open();
    await viewer.goto(link);
    await host.getByText('You can still watch here.', { exact: false }).waitFor();
    assert.equal(await host.evaluate(() => window.displayTrack.readyState), 'ended');
    assert.equal(await host.evaluate(() => window.connections.length), 0);
    assert.ok(await host.isHidden('#live-copy'));
    assert.deepEqual(errors, []);
  });

  test(`${name}: inline presenter camera matches the preview and remains usable with controls folded`, { timeout: 60_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open({ hasTouch: true, viewport: { width: 1920, height: 922 } });
    await installDevices(host);
    await host.goto(url);
    await host.click('#live-button');
    await host.click('#live-start');
    await host.click('#live-camera');
    await host.waitForSelector('#live-dialog', { state: 'hidden' });
    await expectPreview(host);
    // Reopening the link dialog must not mirror the shared camera recursively.
    await host.click('#live-details');
    assert.ok(await host.isVisible('#live-dialog'));
    assert.ok(await host.isHidden('#live-preview'));
    await host.click('#live-dialog [data-close-dialog]');
    const frame = host.locator('#camera-position');
    const before = await frame.boundingBox();
    // Firefox can report 209.000015px when the top edge is fractional.
    assert.equal(Math.round(before.width), 209);
    assert.equal(Math.round(before.height), 209);
    assert.equal(Math.round(before.x + before.width), 1920 - 16);
    assert.equal(Math.round(before.y), 195);
    await frame.click();
    const menu = host.locator('#camera-menu');
    await menu.waitFor();
    const panel = await menu.boundingBox();
    assert.equal(Math.round(panel.width), 310);
    assert.equal(Math.round(before.x - panel.x - panel.width), 12);
    assert.equal(Math.round(panel.y), Math.round(before.y));
    await menu.locator('[data-shape=square]').click();
    await menu.locator('[data-size=large]').click();
    await host.fill('#camera-opacity', '40');
    await expectPreview(host, 'square', 'large', 40);
    assert.ok((await frame.boundingBox()).width > before.width);
    await host.click('#camera-close');
    await dragToUpperLeft(host, '#camera-position');
    assert.ok(await menu.isHidden());
    const moved = await frame.boundingBox();
    assert.ok(moved.x < 600 && moved.y < 350);
    await host.click('#live-collapse');
    assert.ok(await host.isHidden('#live-controls'));
    await expectPreview(host, 'square', 'large', 40);
    await frame.press('Enter');
    await host.click('#camera-move');
    await host.keyboard.press('ArrowLeft');
    assert.ok((await frame.boundingBox()).x < moved.x);
    await host.keyboard.press('Escape');
    assert.deepEqual(await frame.boundingBox(), moved);
    await frame.click();
    await host.click('#camera-reset');
    await expectPreview(host, 'round', 'medium', 100);
    assert.deepEqual(await frame.boundingBox(), before);
    await host.keyboard.press('Escape');
    assert.ok(await menu.isHidden());
    await host.setViewportSize({ width: 320, height: 560 });
    await frame.tap();
    await menu.waitFor();
    const narrow = await menu.boundingBox();
    assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 320 && narrow.y >= 0 && narrow.y + narrow.height <= 560);
    await host.click('#camera-close');
    await host.click('#live-collapse');
    await host.click('#live-camera-toggle');
    await host.waitForFunction(() => window.cameraTrack.readyState === 'ended');
    assert.ok(await frame.isHidden());
    await host.evaluate(() => { window.denyCamera = true; });
    await host.click('#live-camera-toggle');
    await host.waitForSelector('#live-preview-error');
    assert.ok(await host.isHidden('#live-dialog'));
    assert.ok(await frame.isHidden());
    assert.ok(await host.evaluate(() => window.displayTrack.readyState === 'live' && !window.detachedPreview));
    await host.evaluate(() => { window.denyCamera = false; });
    await host.click('#live-camera-toggle');
    await frame.waitFor();
    assert.ok(await host.isHidden('#live-preview-error'));
    // A rendering failure must release the camera without spawning a recovery window.
    await host.locator('#live-camera-preview').dispatchEvent('error');
    await host.waitForSelector('#live-preview-error');
    assert.ok(await frame.isHidden());
    assert.ok(await host.evaluate(() => window.cameraTrack.readyState === 'ended'
      && window.displayTrack.readyState === 'live' && !window.detachedPreview));
    await host.click('#live-camera-toggle');
    await frame.waitFor();
    await host.click('#live-end');
    assert.ok(await frame.isHidden());
    assert.ok(await host.evaluate(() => !window.detachedPreview && window.cameraTrack.readyState === 'ended'));
    assert.deepEqual(errors, []);
  });

  test(`${name}: two viewers receive one WebRTC picture with inline camera and optional microphone`, { timeout: 90_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open();
    await installDevices(host);
    await host.goto(url + '?start=0&secret=never-share#deploy=private');
    await host.click('#live-button');
    await host.click('#live-start');
    await host.click('#live-copy');
    const link = await host.evaluate(() => window.invite);
    assert.equal(link.split('#')[0], url + 'live.html');
    assert.match(new URL(link).hash, /^#[a-f0-9]{32}\.[a-f0-9]{64}$/);
    assert.equal(await host.evaluate(() => window.requests), 0);
    assert.equal(await host.isChecked('#live-camera'), false);
    await host.click('#live-dialog [data-close-dialog]');
    await host.waitForSelector('#live-collapse[aria-expanded=true]');
    assert.equal(await host.locator('#camera-settings').count(), 0);
    assert.ok(await host.isHidden('#camera-position'));
    let moved;
    const watchers = [await open(), await open()];
    for (const page of watchers) {
      const requests = [];
      page.on('request', r => requests.push(r.url()));
      await page.addInitScript(() => {
        for (const key of ['getUserMedia', 'getDisplayMedia']) Object.defineProperty(navigator.mediaDevices, key,
          { value: () => { window.mediaRequested = true; throw new Error('Viewer may not capture'); } });
      });
      await page.goto(link);
      await page.waitForFunction(() => document.getElementById('picture').videoWidth > 0, null, { timeout: 25_000 });
      assert.ok(await page.evaluate(() => !window.mediaRequested && document.getElementById('picture').muted));
      assert.equal(await page.locator('#camera-settings, #camera-allow, #live-collapse').count(), 0);
      assert.equal(page.url(), url + 'live.html');
      assert.ok(!requests.some(r => /(?:__site|app\.mjs|\.wasm|manifest\.json|#)/.test(r)));
      // The first viewer receives live edits. The second joins after the presenter has moved the camera.
      if (page === watchers[0]) {
        await expectCameraInScreen(page, null);
        await host.bringToFront();
        await host.click('#live-camera-toggle');
        await host.waitForSelector('#live-camera-toggle[aria-pressed=true]');
        assert.equal(await host.evaluate(() => window.requests), 1);
        await expectPreview(host);
        await expectCameraInScreen(page, await capturePresenter(host));
        await host.click('#camera-position');
        await host.click('#camera-menu [data-shape=square]');
        await host.click('#camera-menu [data-size=large]');
        await host.click('#camera-close');
        await dragToUpperLeft(host, '#camera-position');
        await host.click('#live-collapse');
        assert.ok(await host.isHidden('#live-controls'));
        await expectPreview(host, 'square', 'large');
        moved = await capturePresenter(host);
        assert.ok(moved.x < 0.5);
      }
      await expectCameraInScreen(page, moved);
    }
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '2');
    assert.ok(await host.evaluate(() => window.requests === 1 && window.cameraTrack.readyState === 'live'
      && window.connections.length === 2 && window.connections.every(pc => {
        const videos = pc.getTransceivers().filter(t => t.receiver.track.kind === 'video');
        return videos.length === 1 && videos[0].sender.track === window.displayTrack;
      })));
    await host.bringToFront();
    await host.click('#live-collapse');
    const [viewer] = watchers;
    await viewer.bringToFront();
    await viewer.click('#fullscreen');
    await viewer.waitForFunction(() => document.fullscreenElement?.contains(document.getElementById('picture')));
    await expectCameraInScreen(viewer, moved);
    await viewer.click('#fullscreen');
    await viewer.waitForFunction(() => !document.fullscreenElement);
    await host.click('#live-mute');
    await host.waitForSelector('#live-mute[aria-pressed=true]');
    assert.deepEqual(await host.evaluate(() => window.connections.map(pc =>
      pc.getSenders().some(sender => sender.track === window.micTrack))), [true, true]);
    for (const page of watchers) {
      assert.equal(await page.evaluate(() => document.getElementById('picture').srcObject.getAudioTracks().length), 1);
    }
    // Chromium provides an audio clock without a physical output. Check decoded samples there too.
    if (name === 'chromium') await viewer.evaluate(() => {
      document.querySelector('#sound').addEventListener('click', () => {
        const context = window.audioContext = new AudioContext();
        const input = context.createMediaStreamSource(document.getElementById('picture').srcObject);
        const analyser = window.analyser = context.createAnalyser();
        input.connect(analyser);
        void context.resume();
      }, { once: true });
    });
    await viewer.click('#sound');
    assert.ok(await viewer.evaluate(() => !document.getElementById('picture').muted));
    if (name === 'chromium') await viewer.waitForFunction(() => {
      const samples = new Float32Array(window.analyser.fftSize);
      window.analyser.getFloatTimeDomainData(samples);
      return samples.some(value => Math.abs(value) > 0.005);
    });
    await host.bringToFront();
    await host.click('#live-camera-toggle');
    await host.waitForFunction(() => window.cameraTrack.readyState === 'ended');
    assert.ok(await host.isHidden('#camera-position'));
    await capturePresenter(host);
    for (const page of watchers) await expectCameraInScreen(page, null);
    // A denied permission or a disconnected camera must leave the screen and microphone running.
    await host.evaluate(() => { window.denyCamera = true; });
    await host.click('#live-camera-toggle');
    await host.waitForSelector('#live-preview-error');
    assert.equal(await host.isChecked('#live-camera'), false);
    assert.ok(await host.isChecked('#live-microphone'));
    assert.ok(await host.isHidden('#camera-position'));
    await host.evaluate(() => { window.denyCamera = false; });
    await host.click('#live-camera-toggle');
    await expectPreview(host, 'square', 'large');
    await expectCameraInScreen(viewer, await capturePresenter(host));
    await host.evaluate(() => {
      window.cameraTrack.stop();
      window.cameraTrack.dispatchEvent(new Event('ended'));
    });
    await host.waitForSelector('#live-camera-toggle[aria-pressed=false]');
    assert.ok(await host.isHidden('#camera-position'));
    await capturePresenter(host);
    await expectCameraInScreen(viewer, null);
    assert.ok(await host.evaluate(() => window.micTrack.readyState === 'live' && window.displayTrack.readyState === 'live'));
    assert.ok(await viewer.evaluate(() => !document.getElementById('picture').muted));
    await host.click('#live-camera-toggle');
    await expectPreview(host, 'square', 'large');
    const restored = await capturePresenter(host);
    await host.click('#live-mute');
    await host.waitForFunction(() => window.micTrack.readyState === 'ended');
    await host.waitForFunction(() => window.connections.every(pc =>
      pc.getSenders().every(sender => sender.track !== window.micTrack)));
    await returnToPlayground(watchers[1], url, '#leave');
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '1');
    await expectCameraInScreen(viewer, restored);
    await host.click('#live-end');
    assert.ok(await host.isHidden('#camera-position'));
    assert.ok(await host.isHidden('#live-collapse'));
    await viewer.getByText('The presentation has ended.').waitFor();
    assert.ok(await host.evaluate(() => window.displayTrack.readyState === 'ended' && window.cameraTrack.readyState === 'ended'));
    await returnToPlayground(viewer, url, '#back');
    await watchers[1].goto(link);
    await watchers[1].getByText('This invitation is invalid or has expired.').waitFor();
    assert.ok(await watchers[1].isVisible('#back'));
    assert.deepEqual(errors, []);
  });
}
