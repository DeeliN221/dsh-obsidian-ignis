/** Host configuration for saved Ignis URL migration. Authentication stays at the external gateway. */
import Schema from '@deepseek-ai/schemastery';

export const name = 'dsh-obsidian-ignis';

/** Optional, browser-synced allowlists. Empty lists make migration opt-in. */
export const Config = Schema.object({
  migration: Schema.object({
    origins: Schema.array(Schema.string()).default([]).description('HTTPS page origins where saved URLs may migrate.'),
    legacyUrls: Schema.array(Schema.string()).default([]).description('Exact retired HTTPS Ignis base URLs.'),
  }).default({}).volatile(),
});

/** The host publishes configuration without registering a service or route. */
export function apply() {}
