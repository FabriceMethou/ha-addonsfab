// Applies the theme saved on this browser before the page draws, so someone on
// the dark theme never sees a flash of the light one. A file, not an inline
// script: the Content-Security-Policy allows scripts from 'self' only.
// AppearanceContext takes over once the app runs (and reads the account's
// choice from the server).
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem('appearance') || 'null') || {};
    var dark = saved.theme === 'dark' ||
      (saved.theme !== 'light' && window.matchMedia &&
       window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {
    // AppearanceContext sets it when the app starts.
  }
})();
