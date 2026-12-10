/**
 * Anything shaped like a BladeCP key: an API key (`bcp_live_`, `bcp_sand_`)
 * or a key of the AI models API (`bcp_ai_`, `bcp_ai_sand_`).
 */
const KEY_PATTERN = /bcp_(live|sand|ai)_[A-Za-z0-9_-]+/g;
const KEY_PREFIX = /^bcp_(?:live|sand|ai)_/;

/**
 * Removes keys from text before it reaches a terminal, a pipe or a file.
 * Known secrets are removed verbatim first; the pattern catches the rest.
 * `shown` lists the values a command reveals on purpose, once (the text of a
 * model key right after it is created): only those exact values survive.
 */
export function redact(
  text: string,
  secrets: Iterable<string> = [],
  shown: Iterable<string> = [],
): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    const prefix = KEY_PREFIX.exec(secret)?.[0] ?? '';
    out = out.split(secret).join(`${prefix}[redacted]`);
  }
  const kept: string[] = [];
  for (const value of shown) {
    if (value.length < 8 || !out.includes(value)) continue;
    out = out.split(value).join(`\u0000${kept.length}\u0000`);
    kept.push(value);
  }
  out = out.replace(KEY_PATTERN, (_match, env: string) => `bcp_${env}_[redacted]`);
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)] ?? '');
}
