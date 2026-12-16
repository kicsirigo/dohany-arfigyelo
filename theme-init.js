(function () {
  try {
    var savedTheme = localStorage.getItem('dohany_theme');
    document.documentElement.dataset.theme =
      savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'dark';
  } catch (_) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
