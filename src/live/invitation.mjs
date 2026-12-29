/** Never inherit deployment parameters, login details, paths or room endpoints from a shared URL. */
export function viewerLink(baseURL, { room, token }) {
  const url = new URL('live.html', baseURL);
  url.hash = `${room}.${token}`;
  return url.href;
}

export function readInvitation(hash) {
  const match = /^#([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(hash);
  return match ? { room: match[1], token: match[2] } : null;
}

export function messageKey(code) {
  switch (code) {
    case 'full': case 'ended': case 'unsupported': case 'capture': case 'unavailable': case 'tabRequired':
      return 'live.' + code;
    case 'invalid': case 'expired': case 'denied': return 'live.invalid';
    case 'microphone': return 'live.micError';
    case 'rate-limited': return 'live.limit';
    default: return 'live.connection';
  }
}
