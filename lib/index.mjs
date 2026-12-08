/**
 * dsh-obsidian-ignis -- host half (deliberately empty).
 *
 * The candidate is a browser-only bundle. It registers no HTTP route, no
 * WebSocket upgrade, no proxy and no service, so it cannot become a new trust
 * boundary and cannot pass DSH cookies or authorization material to Ignis.
 * The panel embeds the existing https://legacy-ignis.example/ entry directly; the
 * browser's own Ignis/Authelia session authenticates that iframe.
 */
export const name = 'dsh-obsidian-ignis';

/** No host-side behavior is part of this candidate. */
export function apply() {}
