// Backup route: if Safari didn't run page.js inside the site's page, add it as a normal page script.
(function () {
  'use strict';
  var api = globalThis.browser || globalThis.chrome;
  function add(file, mark) {
    if (document.documentElement.hasAttribute(mark)) return;
    var s = document.createElement('script');
    s.src = api.runtime.getURL(file);
    s.onload = function () { s.remove(); };
    (document.head || document.documentElement).appendChild(s);
  }
  function inject() {
    add('page.js', 'data-isa-framex');
    add('isa/page-isa.js', 'data-isa-ask');
  }
  if (document.documentElement) inject();
  else document.addEventListener('readystatechange', inject, { once: true });
})();
