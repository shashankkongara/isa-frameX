// Shows ON on the toolbar button while black bars are being removed on that tab.
const api = globalThis.browser || globalThis.chrome;
api.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.badge !== 'string' || !sender.tab) return;
  api.action.setBadgeText({ tabId: sender.tab.id, text: msg.badge });
  if (api.action.setBadgeBackgroundColor) api.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#e50914' });
});
