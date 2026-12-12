/**
 * TabCrate — Manifest V3 Background Script
 * Opens or focuses the TabCrate dashboard when the toolbar icon is clicked.
 *
 * Uses the promise-based `browser` namespace in Firefox and falls back to
 * `chrome` in Chromium browsers. No worker-only globals are used, so this
 * file runs unchanged as a service worker (Chrome/Edge) or background script
 * (Firefox).
 */

'use strict';

const ext =
  typeof globalThis.browser !== 'undefined' ? globalThis.browser : globalThis.chrome;

ext.action.onClicked.addListener(async () => {
  const targetUrl = ext.runtime.getURL('index.html');

  try {
    const existingTabs = await ext.tabs.query({ url: targetUrl });
    if (existingTabs.length > 0) {
      const tab = existingTabs[0];
      if (typeof tab.windowId === 'number') {
        await ext.windows.update(tab.windowId, { focused: true });
      }
      if (typeof tab.id === 'number') {
        await ext.tabs.update(tab.id, { active: true });
      }
      return;
    }

    await ext.tabs.create({ url: targetUrl });
  } catch (err) {
    console.error('TabCrate action handler error:', err);
  }
});
