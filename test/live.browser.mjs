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

async function returnToPlayground(page, url, button) {
  await page.click(button);
  await page.waitForSelector('html[data-mounted]');
  const landing = new URL(page.url());
  assert.equal(landing.origin + landing.pathname, url);
  assert.deepEqual(Object.fromEntries(landing.searchParams), { start: '0', from: 'live' });
  assert.equal(landing.hash, '');
}

async function expectCamera(page) {
  await page.waitForSelector('#camera');
  await page.waitForFunction(() => {
    const camera = document.getElementById('camera');
    return camera.videoWidth > 0 && camera.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  });
  assert.ok(await page.evaluate(() => {
    const screen = document.getElementById('picture');
    const camera = document.getElementById('camera');
    return camera.muted && camera.srcObject.getTracks().length === 1
      && screen.srcObject.getVideoTracks().length === 1
      && screen.videoWidth / screen.videoHeight > 1.8 && camera.videoWidth / camera.videoHeight < 1.5
      && !window.mediaRequested;
  }));
}

async function expectPreview(host, shape, opacity = 100) {
  await host.waitForFunction(({ shape, opacity }) => {
    const preview = window.previewWindow();
    if (!preview || preview.closed) return false;
    const camera = preview.document.getElementById('live-camera-preview');
    return camera?.dataset.shape === shape && camera.muted && camera.videoWidth > 0
      && Number(preview.getComputedStyle(camera).opacity) === opacity / 100
      && camera.srcObject?.getTracks().length === 1 && camera.srcObject.getVideoTracks()[0]?.id === window.cameraTrack.id;
  }, { shape, opacity });
  // Nothing in the shared document should render a second copy of the webcam.
  assert.ok(await host.isHidden('#live-camera-preview'));
}

async function expectPreviewClosed(host) {
  await host.waitForFunction(() => {
    const preview = window.previewWindow();
    return !preview || preview.closed;
  });
}

async function expectLayout(page, shape, size, upperLeft = false, opacity = 100) {
  await page.waitForFunction(({ shape, size, upperLeft, opacity }) => {
    const camera = document.getElementById('camera');
    const { x, y, width, height } = camera.getBoundingClientRect();
    return camera.dataset.shape === shape && camera.dataset.size === size
      && Number(getComputedStyle(camera).opacity) === opacity / 100
      && width > 0 && Math.abs(width - height) < 1
      && (x + width / 2 < innerWidth / 2) === upperLeft
      && (y + height / 2 < innerHeight / 2) === upperLeft;
  }, { shape, size, upperLeft, opacity });
  const { fit, radius } = await page.locator('#camera').evaluate(camera => {
    const style = getComputedStyle(camera);
    return { fit: style.objectFit, radius: style.borderTopLeftRadius };
  });
  assert.equal(fit, 'cover');
  assert.equal(radius === '50%', shape === 'round');
}

async function dragToUpperLeft(page, selector) {
  const { x, y, width, height } = await page.locator(selector).boundingBox();
  const viewport = page.viewportSize();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(viewport.width * 0.24, viewport.height * 0.28, { steps: 5 });
  await page.mouse.up();
}

async function openPresenterSettings(host) {
  await host.evaluate(() => window.previewWindow().document.getElementById('live-camera-preview').click());
  await host.waitForSelector('#camera-menu');
}

for (const name of (process.env.PLAYGROUND_BROWSERS || 'chromium,firefox').split(',')) {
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

  test(`${name}: a blocked presenter preview can be retried from the camera toggle`, { timeout: 60_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open();
    await host.goto(url);
    await host.evaluate(() => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      setInterval(() => ctx.fillRect(0, 0, 100, 100), 100);
      window.requests = 0;
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => canvas.captureStream(10) });
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
        window.requests++;
        const source = canvas.captureStream(10);
        window.cameraTrack = source.getVideoTracks()[0];
        return source;
      } });
      const open = window.open.bind(window);
      let popup;
      window.open = () => null;
      Object.defineProperty(window, 'documentPictureInPicture', { configurable: true,
        value: { requestWindow: async () => { throw new DOMException('Blocked', 'NotAllowedError'); } } });
      window.unblock = () => {
        delete window.documentPictureInPicture;
        window.open = (...args) => (popup = open(...args));
      };
      window.previewWindow = () => window.documentPictureInPicture?.window || popup;
    });
    await host.click('#live-button');
    await host.click('#live-start');
    await host.click('#live-camera');
    await host.click('#live-dialog [data-close-dialog]');
    await host.waitForSelector('#live-preview-error');
    assert.ok(await host.evaluate(() => window.cameraTrack.readyState === 'live'));
    await host.click('#live-camera-toggle');
    await host.waitForFunction(() => window.cameraTrack.readyState === 'ended');
    assert.ok(await host.isHidden('#live-preview-error'));
    await host.evaluate(() => window.unblock());
    await host.click('#live-camera-toggle');
    await expectPreview(host, 'round');
    assert.ok(await host.isHidden('#live-preview-error'));
    assert.equal(await host.evaluate(() => window.requests), 2);
    await host.click('#live-end');
    await expectPreviewClosed(host);
    assert.deepEqual(errors, []);
  });

  test(`${name}: two viewers receive WebRTC screen, camera and audio through a local Live Worker signaling room`, { timeout: 90_000 }, async t => {
    const { open, url, errors } = await fixture(t, name);
    const host = await open();
    await host.addInitScript(() => {
      // Retain the native connections for sender assertions without changing their behavior.
      window.connections = [];
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(config) { super(config); window.connections.push(this); }
      };
      // Inspect the real floating window, including browsers using the separate-window fallback.
      const open = window.open.bind(window);
      let popup;
      window.open = (...args) => (popup = open(...args));
      window.previewWindow = () => window.documentPictureInPicture?.window || popup;
      // Substitute only user-owned hardware and the OS picker. No camera, microphone or desktop is accessed.
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async link => { window.invite = link; } } });
      function videoStream(width, height, color) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        const stream = canvas.captureStream(15);
        const [track] = stream.getVideoTracks();
        let x = 0;
        const timer = setInterval(() => {
          if (track.readyState === 'ended') return clearInterval(timer);
          context.fillStyle = color;
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = '#fff';
          context.fillRect(x++ % width, 0, 10, 10);
        }, 70);
        return stream;
      }
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async options => {
        if (options.audio !== false) throw new Error('Unexpected display audio');
        const stream = videoStream(300, 150, '#197247');
        window.displayTrack = stream.getVideoTracks()[0];
        return stream;
      } });
      window.requests = 0;
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async options => {
        window.requests++;
        if (options.video && options.audio === false) {
          if (window.denyCamera) throw new DOMException('Denied', 'NotAllowedError');
          const stream = videoStream(160, 120, '#851137');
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
    await expectPreviewClosed(host);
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
        assert.ok(await page.isHidden('#camera'));
        await host.bringToFront();
        await host.click('#live-camera-toggle');
        await host.waitForSelector('#live-camera-toggle[aria-pressed=true]');
        assert.equal(await host.evaluate(() => window.requests), 1);
        await expectPreview(host, 'round');
        await expectCamera(page);
        await expectLayout(page, 'round', 'medium');
        assert.ok(await page.isDisabled('#camera-frame'));
        assert.ok(await host.isHidden('#camera-menu'));
        await openPresenterSettings(host);
        assert.equal(await host.getAttribute('#camera-allow', 'aria-checked'), 'false');
        await host.click('#camera-menu [data-shape=square]');
        await host.click('#camera-menu [data-size=large]');
        await host.fill('#camera-opacity', '85');
        await expectPreview(host, 'square', 85);
        await host.click('#camera-allow');
        await page.waitForSelector('#camera-frame:enabled');
        await host.click('#camera-move');
        await host.waitForSelector('#camera-position');
        await dragToUpperLeft(host, '#camera-position');
        await host.waitForSelector('#camera-position', { state: 'hidden' });
        // A late join while folded must still receive the live camera and the presenter's layout.
        await host.click('#live-collapse');
        await host.waitForSelector('#live-collapse[aria-expanded=false]');
        assert.ok(await host.isHidden('#live-controls'));
        await expectPreview(host, 'square', 85);
      }
      await expectCamera(page);
      await expectLayout(page, 'square', 'large', true, 85);
      await page.waitForSelector('#camera-frame:enabled');
    }
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '2');
    assert.ok(await host.isHidden('#live-controls'));
    await expectPreview(host, 'square', 85);
    await host.bringToFront();
    // Settings are opened by the camera and remain available with the toolbar folded.
    await openPresenterSettings(host);
    await host.click('#camera-reset');
    for (const page of watchers) await expectLayout(page, 'round', 'medium');
    assert.equal(await host.getAttribute('#camera-allow', 'aria-checked'), 'true');
    await host.keyboard.press('Escape');
    await host.click('#live-collapse');
    await host.waitForSelector('#live-collapse[aria-expanded=true]');
    assert.ok(await host.isVisible('#live-controls'));
    await expectPreview(host, 'round');
    assert.ok(await host.evaluate(() => window.requests === 1 && window.cameraTrack.readyState === 'live'
      && window.connections.length === 2 && window.connections.every(pc =>
        pc.getSenders().some(sender => sender.track === window.cameraTrack))));
    const [viewer, other] = watchers;
    await openPresenterSettings(host);
    await host.click('#camera-move');
    const before = await viewer.locator('#camera').boundingBox();
    await host.keyboard.press('ArrowLeft');
    await viewer.waitForFunction(x => document.getElementById('camera').getBoundingClientRect().x < x, before.x);
    await host.keyboard.press('Escape');
    await viewer.waitForFunction(x => document.getElementById('camera').getBoundingClientRect().x === x, before.x);
    // With permission, a drag moves just this viewer's inset without opening the menu.
    await viewer.bringToFront();
    await dragToUpperLeft(viewer, '#camera');
    await expectLayout(viewer, 'round', 'medium', true);
    assert.ok(await viewer.isHidden('#camera-menu'));
    await viewer.click('#camera-frame');
    await viewer.waitForSelector('#camera-menu');
    assert.equal(await viewer.locator('#camera-allow').count(), 0);
    await viewer.click('#camera-menu [data-shape=square]');
    await viewer.click('#camera-menu [data-size=small]');
    await viewer.fill('#camera-opacity', '40');
    await expectLayout(viewer, 'square', 'small', true, 40);
    await expectLayout(other, 'round', 'medium');
    await expectPreview(host, 'round');
    await viewer.getByRole('button', { name: 'Follow presenter' }).click();
    await expectLayout(viewer, 'round', 'medium');
    await viewer.keyboard.press('Escape');
    await viewer.waitForSelector('#camera-menu', { state: 'hidden' });

    // Revoking permission closes a menu that is in use and clears local changes.
    await viewer.press('#camera-frame', 'Enter');
    await viewer.fill('#camera-opacity', '10');
    await expectLayout(viewer, 'round', 'medium', false, 10);
    await openPresenterSettings(host);
    // A viewer's opacity choice leaves the presenter's shape and size in sync.
    await host.click('#camera-menu [data-shape=square]');
    await expectLayout(viewer, 'square', 'medium', false, 10);
    await expectLayout(other, 'square', 'medium');
    await host.click('#camera-menu [data-shape=round]');
    await expectLayout(viewer, 'round', 'medium', false, 10);
    await host.click('#camera-allow');
    await viewer.waitForSelector('#camera-frame:disabled');
    assert.ok(await viewer.isHidden('#camera-menu'));
    await expectLayout(viewer, 'round', 'medium');
    await host.click('#camera-allow');
    await viewer.waitForSelector('#camera-frame:enabled');
    await expectLayout(viewer, 'round', 'medium');
    await host.click('#camera-allow');
    await host.click('#camera-menu [data-shape=square]');
    await host.click('#camera-menu [data-size=small]');
    await host.keyboard.press('Escape');
    for (const page of watchers) {
      await page.waitForSelector('#camera-frame:disabled');
      await expectLayout(page, 'square', 'small');
    }
    await viewer.bringToFront();
    await dragToUpperLeft(viewer, '#camera');
    await expectLayout(viewer, 'square', 'small');
    assert.ok(await viewer.isHidden('#camera-menu'));
    await viewer.click('#fullscreen');
    await viewer.waitForFunction(() => document.fullscreenElement?.contains(document.getElementById('camera')));
    await expectCamera(viewer);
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
    await expectPreviewClosed(host);
    for (const page of watchers) await page.waitForSelector('#camera', { state: 'hidden' });
    // A denied permission or a disconnected camera must leave the screen and microphone running.
    await host.evaluate(() => { window.denyCamera = true; });
    await host.click('#live-camera-toggle');
    await host.getByText('Camera access is unavailable.').waitFor();
    assert.equal(await host.isChecked('#live-camera'), false);
    assert.ok(await host.isChecked('#live-microphone'));
    await expectPreviewClosed(host);
    await host.evaluate(() => { window.denyCamera = false; });
    await host.click('#live-camera');
    await host.waitForSelector('#live-camera:checked');
    await host.click('#live-dialog [data-close-dialog]');
    await expectPreview(host, 'square');
    await expectCamera(viewer);
    await host.evaluate(() => {
      window.cameraTrack.stop();
      window.cameraTrack.dispatchEvent(new Event('ended'));
    });
    await host.waitForSelector('#live-camera-toggle[aria-pressed=false]');
    await expectPreviewClosed(host);
    await viewer.waitForSelector('#camera', { state: 'hidden' });
    assert.ok(await host.evaluate(() => window.micTrack.readyState === 'live' && window.displayTrack.readyState === 'live'));
    assert.ok(await viewer.evaluate(() => !document.getElementById('picture').muted));
    // Closing the fallback preview alone does not change the toolbar or live devices.
    await host.evaluate(() => { Object.defineProperty(window, 'documentPictureInPicture', { value: undefined }); });
    await host.click('#live-camera-toggle');
    await expectPreview(host, 'square');
    await host.evaluate(() => window.previewWindow().close());
    await expectPreviewClosed(host);
    assert.equal(await host.getAttribute('#live-collapse', 'aria-expanded'), 'true');
    assert.ok(await host.isVisible('#live-controls'));
    assert.ok(await host.evaluate(() => window.micTrack.readyState === 'live' && window.cameraTrack.readyState === 'live'));
    await expectCamera(viewer);
    await expectLayout(viewer, 'square', 'small');
    await host.click('#live-camera-toggle');
    await host.waitForFunction(() => window.cameraTrack.readyState === 'ended');
    await host.click('#live-camera-toggle');
    await expectPreview(host, 'square');
    await host.click('#live-mute');
    await host.waitForFunction(() => window.micTrack.readyState === 'ended');
    await host.waitForFunction(() => window.connections.every(pc =>
      pc.getSenders().every(sender => sender.track !== window.micTrack)));
    await returnToPlayground(watchers[1], url, '#leave');
    await host.waitForFunction(() => document.getElementById('live-count').textContent === '1');
    await expectCamera(viewer);
    await host.click('#live-end');
    await expectPreviewClosed(host);
    assert.ok(await host.isHidden('#live-collapse'));
    await viewer.getByText('The presentation has ended.').waitFor();
    assert.ok(await viewer.isHidden('#camera'));
    assert.ok(await host.evaluate(() => window.displayTrack.readyState === 'ended' && window.cameraTrack.readyState === 'ended'));
    await returnToPlayground(viewer, url, '#back');
    await watchers[1].goto(link);
    await watchers[1].getByText('This invitation is invalid or has expired.').waitFor();
    assert.ok(await watchers[1].isVisible('#back'));
    assert.deepEqual(errors, []);
  });
}
