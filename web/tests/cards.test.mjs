import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import { act, createElement } from 'react';
import { popoverPosition } from '../src/components/cards/popoverPosition.ts';

test('popover stays inside margins and flips only when needed', () => {
  const viewport = { width: 400, height: 300 };
  const box = { width: 200, height: 100 };
  assert.deepEqual(popoverPosition({ left: 360, top: 150, bottom: 176 }, box, viewport), { left: 184, top: 184 });
  assert.deepEqual(popoverPosition({ left: -2, top: 150, bottom: 177 }, box, viewport), { left: 16, top: 42 });
  assert.deepEqual(popoverPosition({ left: 0, top: 12, bottom: 40 }, { width: 500, height: 500 }, viewport), {
    left: 16,
    top: 16,
  });
});

test('card editors share positioning, dismissal and revision reset', async (t) => {
  const dom = new JSDOM('<main></main>', { url: 'http://127.0.0.1/?demo=1' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    MutationObserver: dom.window.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(() => root.unmount());
    await vite.close();
    dom.window.close();
  });
  const props = {
    actorId: 'me',
    actionStates: {},
    verifications: {},
    attachments: [],
    receipts: {},
    commentCount: 0,
    canInteract: true,
  };
  for (const [name, selector, content] of [
    ['ActionCard', '[data-check-item]', { type: 'action', items: [{ id: 'task', title: 'Task' }] }],
    [
      'AgreementCard',
      '.agree-signer-pill.is-mine',
      { type: 'agreement', clauses: [{ id: 'terms', title: 'Terms', condition: 'OK' }] },
    ],
    [
      'VerificationCard',
      '[data-verify-edit]',
      { type: 'verification', entries: [{ id: 'check', subject: 'Check', expected: 'OK' }] },
    ],
  ]) {
    const component = (await vite.ssrLoadModule('/src/components/cards/' + name + '.tsx'))[name];
    const render = (revision) =>
      act(() =>
        root.render(createElement(component, { ...props, card: { id: name, title: name, ...content }, revision })),
      );
    await render(1);
    const trigger = document.querySelector(selector);
    assert.ok(trigger, name);
    const dialog = () => document.querySelector('[role="dialog"]');
    const open = () => act(() => trigger.click());
    await open();
    assert.ok(dialog(), name);
    trigger.getBoundingClientRect = () => ({ left: 40, top: 50, bottom: 70 });
    await act(() => window.dispatchEvent(new window.Event('scroll')));
    assert.equal(dialog().style.top, '78px');
    await act(() => dialog().dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
    assert.ok(dialog());
    await act(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
    assert.equal(dialog(), null);
    await open();
    await act(() => document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
    assert.equal(dialog(), null);
    await open();
    await render(2);
    assert.equal(dialog(), null);
  }

  const { App } = await vite.ssrLoadModule('/src/App.tsx');
  const { account } = await vite.ssrLoadModule('/src/api/client.ts');
  assert.equal(account, null);
  await act(async () => {
    root.render(createElement(App));
  });
  assert.ok(document.querySelector('[data-check-item="act_api"]'));
  assert.ok(document.querySelector('[data-verify-edit="ver_rows"]'));
  assert.equal(document.querySelectorAll('.card-grid section[data-card-id]').length, 4);
});
