# Live presentations

**Present live** streams a tab or window from the running Playground. One person controls Joomla. Viewers see a video of the changes as they happen, with optional narration and a camera inset. The viewer page never starts PHP or MariaDB. It cannot click in the presenter's site, take control, or keep a copy of its database or files.

## Present a site

1. Open Playground over HTTPS in a desktop browser. Hide private data, including passwords, notifications and API keys.
2. Select **Present live** in the toolbar, read the sharing notice and select **Present live** in the dialog. Choose the Playground tab you want to present in the browser picker. **In Firefox, select one tab. If Firefox only offers windows, applications or entire screens, cancel sharing.** In other browsers, you can also use a dedicated window containing only Playground. Playground rejects full monitors when the browser identifies them.
3. Check the preview and use **Copy link**. Send the link privately. Anyone who has it can join, including someone it was forwarded to. If clipboard access is blocked, copy the text manually before the first viewer connects.
4. **Microphone** and **Camera** start off. Enable either one in the dialog or from the floating **Live** controls. Only the device you select is requested. Turning it off releases it. If the camera is blocked or disconnected, the screen and microphone keep working. System audio stays off.
5. Close the dialog with **×** to keep presenting. The floating **Live** toolbar shows the viewer count. Select the count to reopen the dialog. The arrow folds or restores only the toolbar. A red live indicator remains visible and the screen, camera and microphone continue streaming.
6. Enabling **Camera** from the dialog closes it and shows your camera directly over Playground. It starts round, medium and 85% opaque near the upper right. Click or tap the camera to open **Camera settings**. Choose **Round** or **Square**, select **Small**, **Medium** or **Large** and set **Opacity** from 10% to 100% in five-point steps.
7. Drag the camera itself or choose **Move camera** and click a destination. You can also focus the camera and use the arrow keys. In move mode, press Enter to confirm or Escape to cancel. **Reset** returns the camera to its original size, shape and position at full opacity. **Camera** on the toolbar turns video off or on for everyone.
8. Select **End presentation**, stop sharing in your browser or close the presenting page to end the room for everyone. Ending the presentation releases all shared devices and leaves Joomla running. Reloading the presenter page also ends the session. Start a new presentation for a fresh link.

**Check your preview before sending the link.** The camera, toolbar and settings appear in the picture when you share the tab that contains them. If you select another tab, viewers see that tab instead. Stop and restart sharing if you chose the wrong source.

Firefox controls which sources appear in its native picker. Some versions and desktop environments do not offer individual tabs. Playground stops a reported window, app or screen before opening a room. Firefox can omit the source type even for a genuine tab. In that case Playground accepts the single video track and relies on your selection. It does not check the tab's title, URL or identity. Keep the shared tab on Playground while presenting.

The existing **Share** action creates a deployment link. Use **Download** separately if you want to export the site and distribute it yourself. Live presentations have no recording, package upload or distribution service. A viewer can still record what appears on their own device.

## Watch

Open the original invitation and select **Enable sound** for narration. **Enter fullscreen** enlarges the entire presentation. Only the presenter controls the camera, including its shape, size, position and opacity. You never need to grant screen, camera or microphone access.

Select **Leave** to disconnect just your viewer and return to the Playground landing page. When a presentation ends or the link fails, select **Back to Playground**. Neither action starts a site or connects to a running site in another tab.

The viewer removes the invitation from the address bar. To rejoin after a reload, open the original link again. If the room is full, try again when someone leaves. An ended room requires a new invitation.

## Connections and limits

- The shared Worker allows **six simultaneous viewers**, 24 viewer admissions including reconnects and a maximum room duration of **two hours**. Each viewer has a separate WebRTC connection. Each viewer receives one screen video track, including any visible camera inset, and optional microphone audio. For a slow uplink, reduce the size of the captured window or invite fewer people.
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

Before rollout, check the native picker with non-sensitive tabs. Confirm the existing Chromium prompt. In Firefox, verify the single-tab instruction, cancel and retry. If tabs are available, select one and switch focus to another. Confirm the viewer still sees the selected tab. Record the Firefox version and any experimental preferences separately from the default-profile results.

Open the invite on a different network, verify the screen and microphone, then drag the camera to another corner. Check that the presenter and viewer see one camera in the same place, that the previous location reveals the site and that no extra window opens. End the room and check the old invite and return link. Repeat on a restricted network and confirm a selected relay candidate in `about:webrtc` or `chrome://webrtc-internals` to verify TURN. A successful direct connection alone does not test the relay.
