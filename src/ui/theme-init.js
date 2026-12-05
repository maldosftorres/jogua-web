// Apply preferences before the first paint, including offline navigation.
(() => {
  const prefix = 'jogua:'+new URL('../../',document.currentScript.src).pathname+':';
  const media = matchMedia('(prefers-color-scheme: dark)');
  const valid = {theme:['dark','light','system'],fontSize:['small','medium','large']};
  const defaults = {theme:'dark',fontSize:'small'};
  const prefs = {...defaults};
  const clean = (key,value) => valid[key].includes(value) ? value : defaults[key];
  try { for (const key of Object.keys(prefs)) prefs[key] = clean(key,localStorage.getItem(prefix+key)); }
  catch { document.documentElement.dataset.appearanceStorage = 'unavailable'; }
  function apply() {
    const theme = prefs.theme === 'system' ? (media.matches ? 'dark' : 'light') : prefs.theme;
    Object.assign(document.documentElement.dataset,{theme,themePreference:prefs.theme,fontSize:prefs.fontSize});
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme === 'light' ? '#07549b' : '#10243b');
    window.dispatchEvent(new Event('jogua-theme-change'));
  }
  apply(); media.addEventListener('change',apply);
  window.addEventListener('storage',event => {
    for (const key of Object.keys(prefs)) if (event.key === prefix+key || event.key === null) prefs[key] = clean(key,event.newValue);
    apply();
  });
  window.addEventListener('jogua-appearance',event => {
    for (const key of Object.keys(prefs)) if (Object.hasOwn(event.detail || {},key)) {
      prefs[key] = clean(key,event.detail[key]);
      try { localStorage.setItem(prefix+key,prefs[key]); }
      catch { document.documentElement.dataset.appearanceStorage = 'unavailable'; }
    }
    apply();
  });
})();
