// Runs before styles are painted, including on offline navigation.
(() => {
  const path = new URL('../../',document.currentScript.src).pathname;
  const key = 'jogua:'+path+':theme';
  function apply(theme) {
    document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme === 'light' ? '#07549b' : '#10243b');
    window.dispatchEvent(new Event('jogua-theme-change'));
  }
  let stored;
  try { stored = localStorage.getItem(key); } catch { /* Theme remains usable without storage. */ }
  apply(stored);
  window.addEventListener('storage',event => { if (event.key === key || event.key === null) apply(event.newValue); });
  window.addEventListener('jogua-toggle-theme',() => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(key,next); } catch { /* Apply to this page even when persistence is unavailable. */ }
    apply(next);
  });
})();
