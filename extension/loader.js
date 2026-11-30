// Backup route: if Safari didn't run page.js inside the site's page, add it as a normal page script.
(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  function inject() {
    if (document.documentElement.hasAttribute('data-isa-framex')) return;
    var s = document.createElement('script');
    s.src = api.runtime.getURL('page.js');
    s.onload = function () { s.remove(); };
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.documentElement) inject();
  else document.addEventListener('readystatechange', inject, { once: true });
})();
