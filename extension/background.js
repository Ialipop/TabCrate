/**
 * TabCrate — Manifest V3 Background Service Worker
 * Opens or focuses the TabCrate dashboard when the toolbar icon is clicked.
 */

'use strict';

chrome.action.onClicked.addListener(async () => {
  const targetUrl = chrome.runtime.getURL('index.html');

  try {
    const existingTabs = await chrome.tabs.query({ url: targetUrl });
    if (existingTabs.length > 0) {
      const tab = existingTabs[0];
      if (typeof tab.windowId === 'number') {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
      if (typeof tab.id === 'number') {
        await chrome.tabs.update(tab.id, { active: true });
      }
      return;
    }

    await chrome.tabs.create({ url: targetUrl });
  } catch (err) {
    console.error('TabCrate action handler error:', err);
  }
});
