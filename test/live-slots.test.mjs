import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const slotsModule = process.env.DSH_SLOTS_MODULE;
test('built client registers footer and panel against the actual target SlotCore', { skip: !slotsModule }, async () => {
  const { SlotCore } = await import(pathToFileURL(slotsModule));
  const source = readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8');
  function register(sourceText) {
    const core = new SlotCore();
    core.register({ name: 'root', children: {
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'sidebar.right.pane.tab': { kind: 'keyed', scope: 'root' }
    } }, () => null);
    let factory;
    new Function('window', sourceText)({ __ModuleLoader__: { load: entry => { factory = entry.factory; } } });
    const plugin = factory(id => {
      assert.equal(id, 'react');
      // No rendering here: this test exercises real slot registration validation.
      return { createElement: () => null };
    });
    plugin.apply({
      inject(names, callback) { callback({ effect: fn => fn(), sidebarRightTabs: { register: () => () => {} } }); },
      slots: { inject: (_name, callback) => callback(), register: core.register.bind(core) }
    });
    return core;
  }
  const core = register(source);
  assert.equal(core.entries('sidebar.footer.action').length, 1);
  assert.equal(core.entries('sidebar.footer.action')[0].options.id, 'dsh-obsidian-ignis');
  assert.equal(core.entries('sidebar.right.pane.tab')[0].options.key, 'dsh-obsidian-ignis');
  // A mutation recreates the deployed failure through the same actual SDK.
  const broken = source.replace("name: 'sidebar.footer.action',\n        id: TAB_ID,", "name: 'sidebar.footer.action',");
  assert.notEqual(broken, source);
  assert.throws(() => register(broken), /list slot "sidebar.footer.action" requires options.id/);
});
