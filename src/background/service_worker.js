// The UI is an in-page overlay on Maps, so the toolbar icon just shows/hides it.
chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PANEL' }).catch(() => {});
});
