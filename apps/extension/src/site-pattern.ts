/** Match patterns have no port, and Firefox refuses one that does. */
export function sitePattern(site: string): string {
  const { protocol, hostname } = new URL(site);
  return `${protocol}//${hostname}`;
}
