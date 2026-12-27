# Live presentation Worker

The Worker introduces a presenter to up to six viewers. It handles invitations,
WebRTC offers, answers and ICE candidates. Each viewer has a separate WebRTC
connection to the presenter. Joomla, PHP, MariaDB and the files stay in the
presenter's browser. The Worker receives connection metadata, which can include
network addresses. It has no endpoint to upload a site or receive the video.
If a direct connection fails, an optional TURN provider can forward encrypted
media and charge for traffic.

## Deploy from GitHub

The **Deploy live production** workflow reads the existing `CLOUDFLARE_API_TOKEN`
and `CLOUDFLARE_ACCOUNT_ID` from the `network-production` environment. It
publishes the `joomengine-live` Worker and provisions two SQLite-backed Durable
Objects. The workflow leaves DNS and zone routes under manual control. The
token needs permission to deploy to this Worker. No DNS or zone route write
permission is required for this workflow.

### Set up the Worker and route once

1. In Cloudflare **Workers & Pages**, look for `joomengine-live`. If it doesn't
   exist, choose **Create application → Start with Hello World!**, name it
   `joomengine-live` and deploy. This lets an existing deployment token with
   Editor access to this Worker update it without needing permission to create
   Workers. A read-only token cannot publish code.
2. In the `joomengine.org` zone open **DNS → Records → Add record**. Select
   **AAAA**, name `live`, IPv6 address `100::`, **Proxied** (orange cloud),
   TTL **Auto**. Save. Cloudflare documents [this address for an originless
   setup](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/).
3. Open **Workers & Pages → joomengine-live → Settings → Domains & Routes →
   Add → Route**. Select zone `joomengine.org` and pattern `live.joomengine.org/*`.
   Save the [route](https://developers.cloudflare.com/workers/configuration/routing/routes/).
   Use **Route** for this manually managed DNS record. Fork operators should
   substitute their own zone and hostname in both steps.
4. Run **Actions → Deploy live production → Run workflow** on `main`. This
   replaces the starter code. Verify that `https://live.joomengine.org/health`
   responds with `{"ok":true}`. A DNS record alone cannot invoke the Worker.

### Configure the Pages client

In **Settings → Secrets and variables → Actions → Variables**, configure
the main repository with `PLAYGROUND_LIVE_ENABLED=true` and
`PLAYGROUND_LIVE_ENDPOINT=https://live.joomengine.org`. The Pages build uses
these repository variables to enable the interface and connect to that origin.
Changing the endpoint never changes Cloudflare routing.
Every [fork](../../docs/fork-playground.md#configure-live-presentations)
starts with Live disabled, even if the upstream site is presenting. A fork
that explicitly chooses a shared service needs no Worker deployment or secrets.

| Optional setting | GitHub configuration | Behaviour |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | Variable | Comma-separated exact Playground origins, e.g. `https://playground.joomengine.org,https://kunena.leading.name`. The default `*` accepts HTTPS origins and HTTP loopback for local testing. |
| `TURN_DAILY_LIMIT` | Variable | Deployment-wide maximum credential attempts per UTC day. Defaults to 200. Use 0 to suspend new credentials. |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | Secrets | Cloudflare Realtime TURN key ID and key secret. Keep the deployment API token separate. |
| `STUN_URLS` | Variable | Comma-separated public STUN URLs. Overrides provider STUN while keeping any configured TURN service. |
| `TURN_URLS` | Variable | Comma-separated coturn endpoints, e.g. `turn:relay.example.org:3478?transport=udp,turns:relay.example.org:443?transport=tcp`. |
| `TURN_SHARED_SECRET` | Secret | The coturn server's `static-auth-secret` with `use-auth-secret` enabled. |

Select one TURN provider. The self-managed settings take priority. You can
manage the secrets directly in the Worker dashboard instead. Deployments
preserve existing Worker variables and secrets omitted from GitHub. Remove
the previous provider's variables and secrets from both the dashboard and
GitHub when switching providers. To disable an existing relay, set
the limit to 0, remove its Worker secrets and remove any GitHub values that
would restore them on deployment.

## Test and deploy locally

Run these commands from the repository root. The unit tests require only Node.
The integration tests run real workerd with local WebSockets, a simulated
Cloudflare TURN API and local coturn signing. They use the version of
Miniflare locked by the network Worker.

```sh
node --test services/live-worker/worker.test.mjs
npm ci --ignore-scripts --prefix services/network-worker
node --test services/live-worker/workerd.test.mjs
cd services/live-worker
wrangler=../network-worker/node_modules/.bin/wrangler
"$wrangler" deploy --dry-run
```

To deploy from that directory, authenticate Wrangler, then run
`"$wrangler" deploy`. The configuration disables workers.dev and preview
URLs. Set up the manual route above and check `GET /health` for `{"ok":true}`.
Verify an actual invitation between browsers on different networks as well.
The health check covers HTTP routing only.

To enable Cloudflare TURN manually, create a key in **Realtime → TURN Server**
and enter its ID and secret at the prompts.

```sh
"$wrangler" secret put TURN_KEY_ID
"$wrangler" secret put TURN_KEY_API_TOKEN
```

For coturn, use `"$wrangler" secret put TURN_SHARED_SECRET` and set the
`TURN_URLS` Worker variable. Use `--keep-vars` for manual redeployments
when preserving dashboard variables. Never place secrets in public client
configuration, links, logs or source control.

## Connection policy and cost

- With `iceServers: null` the client requests Worker defaults. Without any
  overrides this supplies Cloudflare STUN only. STUN can discover public addresses but
  cannot relay media through restrictive firewalls.
- An explicit public STUN list or empty array makes the presenter send
  `relay: false`. The Worker returns an empty list to both roles and skips
  provider and quota calls. Each browser uses the fork's public configuration.
- A configured provider issues a different temporary credential to each
  admitted peer. Its expiry is the room deadline plus about one minute.
  Closing a room does not revoke previously issued credentials immediately.
  On quota exhaustion or provider errors, both modes retain your custom STUN
  list if set. Otherwise Cloudflare mode falls back to Cloudflare STUN, and
  self-managed mode falls back to an empty list without calling Cloudflare TURN.
- Each regional edge limits WebSocket upgrades to approximately 24 per IP per
  minute. A room admits six concurrent viewers and 24 successful or reserved
  viewer slots over its lifetime. A separate Durable Object atomically counts
  credential attempts across rooms. Its only record is the UTC day and count.

**Treat paid TURN as opt-in.** Anyone who can create a room can also obtain
a short-lived credential when the provider is enabled. Origin checks restrict
browser use, but other clients can forge that header. A credential limit
cannot cap traffic or the bill. Monitor [TURN analytics](https://developers.cloudflare.com/realtime/turn/analytics/)
and Worker usage. Restrict private services to known origins and, where
appropriate, apply Cloudflare [WAF or rate limiting rules](https://developers.cloudflare.com/network/websockets/)
to the initial `/v1/rooms/` upgrade on the custom domain. Disable any
alternate public workers.dev route if relying on zone rules. Cloudflare
does not inspect individual WebSocket messages with those rules.

## Signaling protocol

Open `wss://<worker-origin>/v1/rooms/<room>` using a fresh 32-character
lowercase hexadecimal room ID. Send the first JSON message within 15 seconds.
The invitation token belongs in the viewer link fragment and the join message.
Keep it out of the request URL. Anyone holding the link can watch.

| Sender | Message | Result |
| --- | --- | --- |
| Presenter | `{type:"create", relay:true}` | The first creator receives `{type:"ready", id:"host", token, iceServers}`. The Worker generates a fresh 64-character lowercase hexadecimal token and ignores any supplied token. |
| Viewer | `{type:"join", token}` | A matching token yields `{type:"ready", id, iceServers}`. Only the presenter receives `{type:"joined", id}`. |
| Presenter | `{type:"offer", id, sdp}` | The identified viewer receives the offer without an ID. |
| Viewer | `{type:"answer", sdp}` | The presenter receives the answer with the viewer's server-assigned ID. |
| Either | `{type:"ice", candidate}` | The presenter supplies the viewer ID for routing. The Worker inserts the sender ID on viewer replies. |
| Presenter | `{type:"remove", id}` | The viewer disconnects and the presenter receives `{type:"left", id}`, as on normal viewer departure. The link remains valid for rejoining. |
| Presenter | `{type:"end"}` or disconnect | All viewers disconnect. Start another presentation for a new link. |

A text `ping` receives an automatic `pong` without waking an idle room.
Errors use `{type:"error", code}` followed by closure. Codes are `invalid`,
`denied`, `unavailable`, `full`, `rate-limited`, `removed`, `ended` and `expired`.
Signaling accepts text frames up to 64 KiB. Each viewer may send 256 messages
and 256 KiB in total. The presenter has the equivalent budget for 24 admissions.

The room lasts two hours at most. Its SQLite record contains the expiry lock.
WebSocket attachments hold the role, admission counters, token digest on the
presenter socket and signaling limits during hibernation. The Worker never
persists SDP, ICE candidates, plaintext invitations or provider responses.
After the presenter leaves, the lock remains until expiry. Reusing the same
room ID later cannot reactivate an old invitation.

See [Cloudflare TURN credentials](https://developers.cloudflare.com/realtime/turn/generate-credentials/),
[coturn REST credentials](https://github.com/coturn/coturn/blob/master/README.turnserver)
and [Durable Object hibernation](https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/).
