/* Not a module on purpose: if a module is missing or broken, this still runs and says so instead of a blank page */
(function () {
  var WAIT = 8000;
  function show(text) {
    var splash = document.getElementById('splash');
    if (!splash || document.getElementById('bootReload')) return;
    var box = document.createElement('div'), button = document.createElement('button');
    box.textContent = text;
    button.id = 'bootReload';
    button.type = 'button';
    button.className = 'btn pri';
    button.textContent = 'Reload';
    button.onclick = function () { location.reload(); };
    splash.append(box, button);
  }
  addEventListener('error', function (e) { if (e.target && e.target.tagName === 'SCRIPT') show('The app could not load. Your data is safe.'); }, true);
  addEventListener('load', function () { setTimeout(function () { show('The app is taking too long to start. Your data is safe.'); }, WAIT); });
})();
