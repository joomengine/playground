# Live presentations

**Present live** streams a tab or window from the running Playground. One person controls Joomla. Viewers see a video of the changes as they happen, with optional narration and a camera inset. The viewer page never starts PHP or MariaDB. It cannot click in the presenter's site, take control, or keep a copy of its database or files.

## Present a site

1. Open Playground over HTTPS in a desktop browser. Hide private data, including passwords, notifications and API keys.
2. Select **Present live** in the toolbar, read the sharing notice and select **Present live** in the dialog. Choose the Playground tab in the browser picker. If your browser only offers windows, use a separate window containing just Playground. The app rejects full monitors when the browser identifies them.
3. Check the preview and use **Copy link**. Send the link privately. Anyone who has it can join, including someone it was forwarded to. If clipboard access is blocked, copy the text manually before the first viewer connects.
4. **Microphone** and **Camera** start off. Enable either one in the dialog or from the floating **Live** controls. Only the device you select is requested. Turning it off releases it. If the camera is blocked or disconnected, the screen and microphone keep working. System audio stays off.
5. Close the dialog with **×** to keep presenting. The **Live** toolbar shows the viewer count and lets you switch devices on or off. Use the arrow to fold or restore the toolbar. A red live indicator remains visible. Folding keeps the camera preview, screen and enabled devices running.
6. Turning on **Camera** opens a muted preview. Click or tap the camera image to open **Camera settings** in Playground. Choose **Round** or **Square**, select **Small**, **Medium** or **Large**, and set **Opacity** from 10% to 100% in five-point steps. Lower opacity lets viewers see the shared screen through the inset. Use **Camera** in the Live controls to stop video for everyone.
7. Drag the camera image to reposition the audience inset. You can also choose **Move presenter camera** and drag the outline, click a destination or use the arrow keys and press Enter. Escape cancels keyboard positioning. **Reset** restores a round, medium, fully opaque camera at the bottom right and keeps the current viewer permission.
8. **Allow viewer adjustments** starts off. Turn it on to let each viewer personalize their own inset. Turn it off to close viewer settings and restore your layout for everyone.
9. Select **End presentation**, stop sharing in your browser or close the presenting page to end the room for everyone. Ending the presentation releases all shared devices and leaves Joomla running. Reloading the presenter page also ends the session. Start a new presentation for a fresh link.

Playground uses Document Picture-in-Picture for the preview, with a separate browser window as a fallback. It uses the same camera feed and displays the crop over a dark background. Dragging the window by its title bar moves it only on your desktop. Closing it leaves the camera live. To reopen a closed or blocked preview, allow pop-ups for Playground and turn the camera off and on. This briefly interrupts camera video for viewers.

Share only the Playground tab or window. Viewers can see the toolbar, settings and placement guide whenever they appear inside the shared area.

The existing **Share** action creates a deployment link. Use **Download** separately if you want to export the site and distribute it yourself. Live presentations have no recording, package upload or distribution service. A viewer can still record what appears on their own device.

## Watch

Open the original invitation and select **Enable sound** for narration. If the presenter enables their camera, the inset follows their chosen shape, size, opacity and position, even if you join mid-presentation. **Enter fullscreen** keeps the screen and camera together.

If the presenter allows adjustments, click or tap the camera for settings, or drag it to move it. Your changes affect only your screen. Settings you leave alone still follow the presenter. Choose **Follow presenter** to discard your changes. Only the presenter can turn the camera on or off. You never need to grant screen, camera or microphone access.

Select **Leave** to disconnect just your viewer and return to the Playground landing page. When a presentation ends or the link fails, select **Back to Playground**. Neither action starts a site or connects to a running site in another tab.

The viewer removes the invitation from the address bar. To rejoin after a reload, open the original link again. If the room is full, try again when someone leaves. An ended room requires a new invitation.

## Connections and limits

- The shared Worker allows **six simultaneous viewers**, 24 viewer admissions including reconnects and a maximum room duration of **two hours**. Each viewer has a separate WebRTC connection. Enabling the camera adds another video track per viewer and uses more upload bandwidth and, where applicable, TURN traffic. For a slow uplink, reduce the size of the captured window or invite fewer people.
- Native WebRTC negotiates a direct encrypted connection when possible. Peers can learn each other's network addresses. The signaling Worker receives room and connection metadata. It does not receive the video. A configured TURN service can relay encrypted media when a direct path fails.
- Without TURN credentials, or when the relay budget is exhausted, some networks cannot connect. The default shared configuration uses Cloudflare STUN. Optional Cloudflare TURN or self-managed coturn credentials come from the Worker only.
- Live is off by default. Each repository must set `PLAYGROUND_LIVE_ENABLED=true` and supply its own endpoint. The main site uses `PLAYGROUND_LIVE_ENDPOINT=https://live.joomengine.org`. Forks do not inherit either value. See [fork configuration](fork-playground.md#configure-live-presentations) for the exact steps and [Worker setup](../services/live-worker/README.md) for credentials, quota, origins and deployment.

## Verification

Run the following from the repository root with the project's Node version and Playwright browsers installed.

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix services/network-worker
node --test test/live-*.test.mjs services/live-worker/*.test.mjs
node --test test/live.browser.mjs
bash services/live-worker/deploy.sh --dry-run
```

The browser tests use synthetic capture devices, local STUN and a real local Worker. They exercise two viewers, late joins, the independent toolbar, camera settings, local changes and permission revocation. They require no cloud credentials.

Before rollout, test the actual tab or window picker in Chromium and Firefox, including desktop portal permissions on Wayland. Open the invite on a different network, verify the screen, microphone audio and separate camera inset, then end the room and check the old invite and return link. Repeat on a restricted network and confirm a selected relay candidate in `about:webrtc` or `chrome://webrtc-internals` to verify TURN. A successful direct connection alone does not test the relay.
