/*
 * Says so when the app cannot start (#511).
 *
 * The server sends readable HTML, but nothing on it works until the scripts
 * have run. When one cannot be downloaded, or the browser is too old to parse
 * it, the page would look fine and ignore every tap. This reveals the message
 * the server rendered hidden (`#boot-fallback` in src/app/layout.tsx).
 *
 * Plain ES5, loaded on its own before the app's scripts: it has to run in the
 * browsers they do not. BootMarker sets `__SCI_BOOTED__` once React is up;
 * from then on the error boundaries take over.
 */
(function () {
  var GRACE_MS = 10000;

  function show() {
    if (window.__SCI_BOOTED__) return;
    var message = document.getElementById('boot-fallback');
    if (message) message.hidden = false;
    else document.addEventListener('DOMContentLoaded', show);
  }

  window.addEventListener(
    'error',
    function (event) {
      // A failed download is reported on the <script>; a script that could
      // not be parsed or crashed is reported on the window, by file name.
      var source = (event.target && event.target.src) || event.filename || '';
      if (String(source).indexOf('/_next/static/') !== -1) show();
    },
    true,
  );

  // Anything that stops the app without an error event.
  window.addEventListener('load', function () {
    setTimeout(show, GRACE_MS);
  });
})();
