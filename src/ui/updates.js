import { $,el,iconOnly,url } from './common.js';

const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function deadline(promise,ms,message) {
  let timer;
  try { return await Promise.race([promise,new Promise((_,reject) => { timer = setTimeout(() => reject(new Error(message)),ms); })]); }
  finally { clearTimeout(timer); }
}
function installed(worker) {
  return new Promise((resolve,reject) => {
    const changed = () => {
      if (['installed','activated','redundant'].includes(worker.state)) {
        worker.removeEventListener('statechange',changed); clearTimeout(timer);
        if (worker.state === 'redundant') reject(new Error('No se pudo descargar la actualización. Podés volver a intentar.'));
        else resolve();
      }
    };
    const timer = setTimeout(() => { worker.removeEventListener('statechange',changed); reject(new Error('La descarga está tardando. Volvé a comprobar en un momento.')); },30000);
    worker.addEventListener('statechange',changed); changed();
  });
}
async function activate(worker) {
  const channel = new MessageChannel();
  try {
    const response = new Promise(resolve => { channel.port1.onmessage = event => resolve(event.data); });
    worker.postMessage({type:'JOGUA_APPLY_UPDATE'},[channel.port2]);
    const result = await deadline(response,8000,'No se pudo activar la actualización. Volvé a intentar.');
    if (!result?.ok) throw new Error(result?.reason === 'other-windows'
      ? 'Cerrá las otras ventanas o pestañas de Joguá y volvé a tocar Actualizar ahora.'
      : 'La actualización ya no está disponible. Volvé a buscar.');
  } finally { channel.port1.close(); channel.port2.close(); }
}

export function setupOffline() {
  const offline = $('#offline'), check = $('#check-update'), apply = $('#apply-update'), status = $('#update-status');
  if ($('#app-version')) $('#app-version').textContent = document.querySelector('meta[name=jogua-release]').content;
  const notice = el('section','card update-notice'); notice.id = 'update-notice'; notice.hidden = true;
  const heading = el('h2','','Actualización disponible');
  const message = el('p'); message.id = 'update-message'; message.setAttribute('role','status');
  const update = iconOnly(el('button'),'download','Actualizar ahora'); update.type = 'button'; update.id = 'update-notice-apply';
  notice.append(heading,message,update); $('.content').prepend(notice);
  if (!('serviceWorker' in navigator)) {
    offline.textContent = 'Modo sin conexión no disponible';
    if (status) status.textContent = 'Este navegador no permite actualizar la app instalada.';
    if (check) check.disabled = true;
    return;
  }
  const progress = el('dialog','form-dialog'); progress.id = 'update-progress'; progress.setAttribute('aria-labelledby','update-progress-title');
  const title = el('h2','','Preparando actualización'); title.id = 'update-progress-title'; title.tabIndex = -1;
  progress.append(title,el('p','','Esperando a que terminen los guardados. La app se recargará cuando esté lista.'));
  progress.addEventListener('cancel',event => event.preventDefault()); document.body.append(progress);

  // Submitted forms are cleared only after their handler succeeds; closing a modal cancels its draft.
  const drafts = new Set();
  const edited = event => {
    const form = event.target.closest('form');
    if (form) drafts.add(form);
    else if (event.target.matches('[data-update-draft]')) drafts.add(event.target);
  };
  document.addEventListener('input',edited,true); document.addEventListener('change',edited,true);
  document.addEventListener('reset',event => drafts.delete(event.target),true);
  document.addEventListener('close',event => { for (const draft of drafts) if (event.target.contains(draft)) drafts.delete(draft); },true);
  window.addEventListener('jogua-form-saved',event => drafts.delete(event.detail));
  async function safeToReload() {
    const until = Date.now()+8000;
    while (document.querySelector('[data-saving]')) {
      if (Date.now() > until) throw new Error('Todavía hay una operación en curso. Esperá a que termine y volvé a intentar.');
      await delay(50);
    }
    const pending = [];
    window.dispatchEvent(new CustomEvent('jogua-before-update',{detail:{waitUntil:promise => pending.push(promise)}}));
    await deadline(Promise.all(pending),8000,'Todavía hay cambios guardándose. Volvé a intentar en un momento.');
    if ([...drafts].some(node => node.isConnected)) throw new Error('Guardá los formularios o aplicá el precio unitario pendiente antes de actualizar.');
  }

  let registration, registering, checking = false, applying = false, reloadReady = false, lastCheck = 0, feedback = '';
  let controller = navigator.serviceWorker.controller;
  const available = () => Boolean(registration?.waiting || reloadReady);
  function render() {
    const ready = available();
    notice.hidden = !ready;
    const text = applying ? 'Preparando actualización…' : checking ? 'Buscando y descargando actualizaciones…'
      : feedback || (ready ? 'Hay una nueva versión lista. Tocá Actualizar ahora para usarla.' : 'Podés buscar nuevas versiones de Joguá.');
    message.textContent = text;
    if (status) status.textContent = text;
    if (check) check.disabled = checking || applying;
    if (apply) { apply.hidden = !ready; apply.disabled = applying || checking; }
    update.disabled = applying || checking;
    offline.textContent = navigator.onLine
      ? registration?.active ? 'Disponible sin conexión' : 'Preparando uso sin conexión…'
      : 'Estás sin conexión';
    if (ready) offline.textContent += ' · Actualización lista';
  }
  function observe() {
    const worker = registration.installing;
    if (!worker) { render(); return; }
    feedback = '';
    worker.addEventListener('statechange',() => {
      if (worker.state === 'redundant') feedback = 'No se pudo descargar la actualización. La versión actual sigue disponible.';
      else if (['installed','activated'].includes(worker.state)) feedback = '';
      render();
    }); render();
  }
  async function register() {
    if (!registering) registering = navigator.serviceWorker.getRegistration(url('sw.js')).then(existing => existing || navigator.serviceWorker.register(url('sw.js'),{updateViaCache:'none'})).then(reg => {
      registration = reg; reg.addEventListener('updatefound',observe); observe(); return reg;
    }).catch(error => { registering = null; throw error; });
    return registering;
  }
  async function checkForUpdates(manual = false) {
    if (checking || applying) return;
    if (!navigator.onLine) { if (manual) feedback = 'Sin conexión. Conectate a internet para buscar actualizaciones.'; render(); return; }
    if (!manual && Date.now()-lastCheck < 60000) return;
    lastCheck = Date.now(); checking = true; feedback = ''; render();
    try {
      await deadline(register(),15000,'No se pudo preparar la búsqueda. Volvé a intentar.');
      await deadline(registration.update(),15000,'No se pudo comprobar la versión. Volvé a intentar.');
      if (registration.installing) await installed(registration.installing);
      feedback = available() ? '' : 'Tenés la versión más reciente.';
    } catch (error) { feedback = error.message.includes('actualiz') || error.message.includes('Volvé') ? error.message : 'No se pudo buscar actualizaciones. Volvé a intentar con conexión.'; }
    finally { checking = false; render(); }
  }
  async function applyUpdate() {
    if (applying || checking || !available()) return;
    if (document.body.dataset.ready !== 'true' || document.querySelector('dialog[open]')) {
      feedback = 'Terminá o cerrá el formulario abierto antes de actualizar.'; render(); return;
    }
    applying = true; feedback = ''; render(); progress.showModal(); title.focus();
    let reloading = false, changed;
    try {
      await safeToReload();
      if (!reloadReady) {
        const worker = registration.waiting;
        if (!worker) throw new Error('La actualización ya no está disponible. Volvé a buscar.');
        const controlled = new Promise(resolve => { changed = resolve; navigator.serviceWorker.addEventListener('controllerchange',changed,{once:true}); });
        await activate(worker);
        await deadline(controlled,15000,'La activación está tardando. Volvé a intentar en un momento.');
      }
      reloading = true; location.reload();
    } catch (error) { feedback = error.message; }
    finally {
      if (changed) navigator.serviceWorker.removeEventListener('controllerchange',changed);
      if (!reloading) { applying = false; progress.close(); render(); }
    }
  }
  navigator.serviceWorker.addEventListener('controllerchange',() => {
    if (controller) reloadReady = true;
    controller = navigator.serviceWorker.controller; render();
  });
  check?.addEventListener('click',() => checkForUpdates(true));
  apply?.addEventListener('click',applyUpdate); update.addEventListener('click',applyUpdate);
  window.addEventListener('online',() => { render(); checkForUpdates(); });
  window.addEventListener('offline',render);
  document.addEventListener('visibilitychange',() => { if (document.visibilityState === 'visible') checkForUpdates(); });
  // Periodic checks run only while the app is visible; no push permission or backend is needed.
  setInterval(() => { if (document.visibilityState === 'visible') checkForUpdates(); },5*60*1000);
  register().then(() => { render(); checkForUpdates(); }).catch(() => {
    feedback = 'No se pudo preparar el uso sin conexión. Volvé a buscar actualizaciones con conexión.'; render();
    offline.textContent = 'Preparación offline incompleta';
  });
}
