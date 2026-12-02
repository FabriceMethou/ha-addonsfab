// Applies the look saved on this browser before the page draws, so someone on
// the new look never sees a flash of the classic one. A file, not an inline
// script: the Content-Security-Policy allows scripts from 'self' only.
// AppearanceContext takes over once the app runs (and reads the account's
// choice from the server).
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem('appearance') || 'null');
    if (!saved || saved.look !== 'new') return;
    var dark = saved.theme === 'dark' ||
      (saved.theme !== 'light' && window.matchMedia &&
       window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-look', 'new');
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {
    // The classic look, as before.
  }
})();
