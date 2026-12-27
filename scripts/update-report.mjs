import { appendFile } from 'node:fs/promises';

// Escaping is important here. Publisher errors can contain arbitrary text,
// including line breaks and GitHub Actions workflow commands.
export async function warnRetained(label, error, env = process.env) {
  const reason = String(error?.message || error).replace(/\s+/g, ' ').slice(0, 360);
  const message = `${label} kept its previous verified version. ${reason}`;
  console.warn(env.GITHUB_ACTIONS ? `::warning::${message.replaceAll('%', '%25')}` : message);
  if (env.GITHUB_STEP_SUMMARY) {
    const safe = message.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    await appendFile(env.GITHUB_STEP_SUMMARY, `- <code>${safe}</code>\n`);
  }
}

// Standalone commands remain strict unless the caller requests a partial refresh.
export const reportFailure = process.env.PLAYGROUND_PARTIAL_REFRESH === 'true' ? warnRetained : undefined;
