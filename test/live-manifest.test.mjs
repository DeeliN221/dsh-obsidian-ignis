import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// This opt-in deployment test consumes the actual target Host boot graph, not
// a list of package names invented by the plugin or a mock require() function.
const bootPath = process.env.DSH_TARGET_BOOT;
test('every client dependency exists in the captured target Host graph', { skip: !bootPath }, () => {
  const captured = JSON.parse(readFileSync(bootPath, 'utf8'));
  const graph = captured.boot ?? captured;
  assert.ok(Array.isArray(graph.entries), 'capture must include real Host entries');
  const ids = new Set(graph.entries.map(row => row.id));
  const candidate = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const missing = candidate.dsh.client.inject.filter(id => !ids.has(id));
  assert.deepEqual(missing, [], 'declared dependency is unavailable on target Host');
  // The captured failure must remain detectable by the same target inventory.
  assert.equal(ids.has('@deepseek-ai/dsh-client-ui-slots'), false);
  assert.ok(ids.has('@deepseek-ai/dsh-client-ui-renderer'));
  assert.ok(ids.has('@deepseek-ai/dsh-client-ui-sidebar-right'));
});
