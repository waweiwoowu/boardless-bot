/**
 * Whether a host is on this machine or its network (Q50: the word generator's LLMs are local only; Q69: the AI
 * players' too): `localhost`, a loopback, private, link-local or CGNAT (Tailscale's `100.64/10`) IPv4 address, IPv6's
 * loopback, unique-local and link-local ranges, a single-label name (`gpu-box`, a compose service),
 * `host.docker.internal`, or a name under `.local`, `.lan`, `.internal` or `.home.arpa`. Anything else — a hosted
 * API — is not. A process's config refuses a base URL whose host isn't (the bot's `loadConfig`).
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (host.includes(':')) return host === '::1' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host);
  if (!host.includes('.')) return host.length > 0;
  return (
    host === 'host.docker.internal' ||
    ['.local', '.lan', '.internal', '.home.arpa'].some((suffix) => host.endsWith(suffix))
  );
}
