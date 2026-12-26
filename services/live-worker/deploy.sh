#!/usr/bin/env bash
# Run from the repository root after installing the locked Worker tools.
set -euo pipefail
umask 077

wrangler=services/network-worker/node_modules/.bin/wrangler
directory=services/live-worker
config=$(mktemp "$directory/deploy.XXXXXX.jsonc")
secrets_file=$(mktemp)
trap 'rm -f "$config" "$secrets_file"' EXIT
endpoint=${PLAYGROUND_LIVE_ENDPOINT:-}
if [[ -z "$endpoint" && ${GITHUB_REPOSITORY:-} == joomengine/playground ]]; then
  endpoint=$(jq -er '.endpoint' config/live.json)
fi
# Apply a custom hostname only in the operator's zone. A fork can start on workers.dev.
domain=$(node --input-type=module - "$endpoint" <<'JS'
import { normalizeLiveSettings } from './src/live-config.mjs';
const endpoint = process.argv[2];
if (process.env.STUN_URLS) {
  const urls = process.env.STUN_URLS.split(',').map(url => url.trim());
  normalizeLiveSettings({ iceServers: [{ urls }] });
}
if (endpoint) {
  const url = new URL(normalizeLiveSettings({ endpoint }).endpoint);
  if (url.protocol !== 'https:' || url.port) throw new Error('A custom domain requires an HTTPS origin on the default port.');
  if (!url.hostname.endsWith('.workers.dev')) console.log(url.hostname);
}
JS
)
jq --arg host "$domain" '
  if $host != "" then .workers_dev = false | .routes = [{ pattern: $host, custom_domain: true }] else . end
  | .vars = ({ALLOWED_ORIGINS: env.ALLOWED_ORIGINS, STUN_URLS: env.STUN_URLS, TURN_URLS: env.TURN_URLS, TURN_DAILY_LIMIT: env.TURN_DAILY_LIMIT}
      | with_entries(select(.value != null and .value != "")))
' "$directory/wrangler.jsonc" > "$config"

if [[ -n ${TURN_KEY_ID:-} || -n ${TURN_KEY_API_TOKEN:-} ]]; then
  : "${TURN_KEY_ID:?Set both Cloudflare TURN secrets}" "${TURN_KEY_API_TOKEN:?Set both Cloudflare TURN secrets}"
  if [[ -n ${TURN_SHARED_SECRET:-} || -n ${TURN_URLS:-} ]]; then
    echo 'Choose one TURN provider.' >&2
    exit 1
  fi
elif [[ -n ${TURN_SHARED_SECRET:-} || -n ${TURN_URLS:-} ]]; then
  : "${TURN_SHARED_SECRET:?Set the coturn secret}" "${TURN_URLS:?Set the coturn URLs}"
fi
jq -n '{TURN_KEY_ID: env.TURN_KEY_ID, TURN_KEY_API_TOKEN: env.TURN_KEY_API_TOKEN, TURN_SHARED_SECRET: env.TURN_SHARED_SECRET}
  | with_entries(select(.value != null and .value != ""))' > "$secrets_file"
unset TURN_KEY_ID TURN_KEY_API_TOKEN TURN_SHARED_SECRET
args=(deploy --config "$config" --keep-vars)
if jq -e 'length > 0' "$secrets_file" >/dev/null; then
  args+=(--secrets-file "$secrets_file")
fi
"$wrangler" "${args[@]}" "$@"
