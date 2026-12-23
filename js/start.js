/* Runs before anything is drawn, so the page opens in your style with no flash of another one. */
try {
  if (!localStorage.getItem('ledger.look2026')) { localStorage.setItem('ledger.theme', JSON.stringify('light')); localStorage.setItem('ledger.look2026', '1'); }
  var t = localStorage.getItem('ledger.theme'), mode = t ? JSON.parse(t) : 'light';
  if (mode !== 'auto') document.documentElement.setAttribute('data-theme', mode);
  /* phones and slower machines get the light version of the effects (same look, much less work per frame) */
  if (matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4) document.documentElement.classList.add('lite');
  var sk = localStorage.getItem('ledger.skin'); sk = sk ? JSON.parse(sk) : 'classic';
  if (sk === 'aurora') {
    document.documentElement.setAttribute('data-skin', 'aurora');
    var f = document.createElement('link'); f.id = 'aurFonts'; f.rel = 'stylesheet';
    f.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800&family=Space+Grotesk:wght@500..700&display=swap';
    document.head.appendChild(f);
  }
} catch (e) { document.documentElement.setAttribute('data-theme', 'light'); }
