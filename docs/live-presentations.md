# Live presentations

**Present live** streams only the Playground tab where you start the presentation. One person controls Joomla. Viewers see a video of the changes as they happen, with optional narration and a camera inset. The viewer page never starts PHP or MariaDB. It cannot click in the presenter's site, take control, or keep a copy of its database or files.

## Present a site

1. Open Playground in its own top-level tab over HTTPS. Use a desktop browser that supports tab sharing and Capture Handle, such as Chrome or Edge. Firefox 162 can watch presentations but lacks the APIs needed to verify a presenting tab. Hide private data, including passwords, notifications and API keys.
2. Select **Present live** in the toolbar, read the sharing notice and select **Present live** in the dialog. Confirm **this tab** in the browser picker. If it is missing, cancel. Selecting a window, application, screen or any other tab (even another Playground) stops capture before a room opens. You can retry immediately.
3. Check the preview and use **Copy link**. Send the link privately. Anyone who has it can join, including someone it was forwarded to. If clipboard access is blocked, copy the text manually before the first viewer connects.
4. **Microphone** and **Camera** start off. Enable either one in the dialog or from the floating **Live** controls. Only the device you select is requested. Turning it off releases it. If the camera is blocked or disconnected, the screen and microphone keep working. System audio stays off.
5. Close the dialog with **×** to keep presenting. The floating **Live** toolbar shows the viewer count. Select the count to reopen the dialog. The arrow folds or restores only the toolbar. A red live indicator remains visible and the screen, camera and microphone continue streaming.
6. Enabling **Camera** from the dialog closes it and shows your camera directly over Playground. It starts round, medium and 85% opaque near the upper right. Click or tap the camera to open **Camera settings**. Choose **Round** or **Square**, select **Small**, **Medium** or **Large** and set **Opacity** from 10% to 100% in five-point steps.
7. Drag the camera itself or choose **Move camera** and click a destination. You can also focus the camera and use the arrow keys. In move mode, press Enter to confirm or Escape to cancel. **Reset** returns the camera to its original size, shape and position at full opacity. **Camera** on the toolbar turns video off or on for everyone.
8. Select **End presentation**, stop sharing in your browser or close the presenting page to end the room for everyone. Ending the presentation releases all shared devices and leaves Joomla running. Reloading the presenter page also ends the session. Start a new presentation for a fresh link.

The camera, toolbar and settings are visible as part of the shared tab. Changing focus leaves the same tab on air. To present another Playground, end the current session and start a new one from that tab.

### How Playground checks the tab

The browser controls which choices appear. Before opening a signaling connection, Playground requires a browser-tab video track and a [Capture Handle](https://developer.chrome.com/docs/web-platform/capture-handle) matching its own origin and a fresh random value for this attempt. The handle is visible only to the same origin and is separate from the invitation. Playground checks again on source changes, when opening the room, before connecting each viewer and during the existing heartbeat. A failed check ends the session and releases the devices.

These checks run in the presenter’s browser. They cannot authenticate a modified client to the Worker, filter what the presenter puts inside the tab or guarantee that a browser reports a change before the next video frame.

The existing **Share** action creates a deployment link. Use **Download** separately if you want to export the site and distribute it yourself. Live presentations have no recording, package upload or distribution service. A viewer can still record what appears on their own device.

## Watch

Open the original invitation and select **Enable sound** for narration. **Enter fullscreen** enlarges the entire presentation. Only the presenter controls the camera, including its shape, size, position and opacity. You never need to grant screen, camera or microphone access.

Select **Leave** to disconnect just your viewer and return to the Playground landing page. When a presentation ends or the link fails, select **Back to Playground**. Neither action starts a site or connects to a running site in another tab.

The viewer removes the invitation from the address bar. To rejoin after a reload, open the original link again. If the room is full, try again when someone leaves. An ended room requires a new invitation.

## Connections and limits

- The shared Worker allows **six simultaneous viewers**, 24 viewer admissions including reconnects and a maximum room duration of **two hours**. Each viewer has a separate WebRTC connection. Each viewer receives one tab video track, including any visible camera inset, and optional microphone audio. For a slow uplink, reduce the tab's viewport size or invite fewer people.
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

The browser tests use synthetic capture devices, local STUN and a real local Worker. They send screenshots of the rendered presenter page through the shared video track and check the decoded picture for both viewers, including a late join. They also cover camera placement, opacity, toolbar folding and device failures. They require no cloud credentials.

Before rollout, check the native picker with non-sensitive tabs. Confirm that cancellation and rejected sources leave no invitation and no active capture. In Firefox without Capture Handle, verify that presenting is blocked before the picker and that an invitation still opens. From a supported browser, share the current Playground tab, then focus another tab and verify the picture stays on Playground.

Open the invite on a different network, verify the screen and microphone, then drag the camera to another corner. Check that the presenter and viewer see one camera in the same place, that the previous location reveals the site and that no extra window opens. End the room and check the old invite and return link. Repeat on a restricted network and confirm a selected relay candidate in `about:webrtc` or `chrome://webrtc-internals` to verify TURN. A successful direct connection alone does not test the relay.
