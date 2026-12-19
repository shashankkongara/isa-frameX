// Shows ON on the toolbar button while black bars are being removed on that tab, and keeps the toolbar
// button switched off (greyed) on every site other than YouTube and Netflix.
const api = globalThis.browser || globalThis.chrome;

// Isa, the assistant: the reply check, the provider clients and the worker that answers the panel.
try { importScripts('isa/schema.js', 'isa/stream.js', 'isa/captions.js', 'isa/providers.js', 'isa/brain.js', 'isa/baseline.js', 'isa/worker.js'); }
catch (e) { console.warn('[ISA FrameX] Isa did not load', e); }
const SITES = /^https?:\/\/([^/]+\.)?(youtube\.com|netflix\.com)(\/|$)/;

api.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.badge !== 'string' || !sender.tab) return;
  api.action.setBadgeText({ tabId: sender.tab.id, text: msg.badge });
  if (api.action.setBadgeBackgroundColor) api.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#8b5cf6' });
});

// The tab's address is only visible for the two sites the extension may run on (its host permissions), so
// any tab without one is another site.
function check(tab) {
  if (!tab || tab.id == null || !api.action.enable) return;
  try {
    const p = SITES.test(tab.url || tab.pendingUrl || '') ? api.action.enable(tab.id) : api.action.disable(tab.id);
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* tab already closed */ }
}
function checkAll() {
  try { api.tabs.query({}, (tabs) => (tabs || []).forEach(check)); } catch (e) { /* not available */ }
}
api.tabs.onUpdated.addListener((id, info, tab) => { if (info.url || info.status) check(tab); });
api.tabs.onActivated.addListener(({ tabId }) => { try { api.tabs.get(tabId, check); } catch (e) { /* gone */ } });
if (api.tabs.onCreated) api.tabs.onCreated.addListener(check);
api.runtime.onInstalled.addListener(checkAll);
if (api.runtime.onStartup) api.runtime.onStartup.addListener(checkAll);
checkAll();
