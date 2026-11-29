/* Runs before first paint so the saved theme never flashes */
(function () {
  try {
    var theme = localStorage.getItem('clockOfMaster.look');
    if (/^(pixel|midnight|graphite|oled|daylight|porcelain)$/.test(theme)) document.documentElement.dataset.theme = theme;
  } catch (error) { /* storage blocked: the default theme is fine */ }
})();
