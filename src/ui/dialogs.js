import { el,iconOnly,listen } from './common.js';

// Keep forms and their listeners intact when moving them into the top layer.
export function modal(content,title,{id,trigger,host,beforeOpen} = {}) {
  const dialog = el('dialog','form-dialog');
  dialog.id = id || 'dialog-'+crypto.randomUUID();
  const heading = el('h2','',title); heading.id = dialog.id+'-title';
  dialog.setAttribute('aria-labelledby',heading.id);
  const header = el('div','dialog-head');
  const close = iconOnly(el('button','secondary'),'close','Cerrar'); close.type = 'button';
  header.append(heading,close);
  const error = el('p','error'); error.setAttribute('role','alert'); error.dataset.dialogError = ''; error.hidden = true;
  dialog.append(header,error,content);
  (host || document.body).append(dialog);
  const open = () => {
    error.hidden = true; beforeOpen?.();
    dialog.showModal();
    (content.querySelector('input:not([type=hidden]),select,textarea,button') || close).focus();
    dialog.scrollTop = 0;
  };
  const busy = () => content.hasAttribute('data-saving') || Boolean(content.querySelector('[data-saving]'));
  const dismiss = () => { if (!busy()) dialog.close(); };
  close.addEventListener('click',dismiss);
  // Avoid dismissing a form while its asynchronous save is in progress.
  dialog.addEventListener('cancel',event => {
    if (busy()) event.preventDefault();
  });
  dialog.addEventListener('keydown',event => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')]
      .filter(node => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  if (trigger) trigger.addEventListener('click',open);
  return {dialog,heading,open,dismiss};
}

export function copyModal(trigger,title,copy,host) {
  const content = el('form','stack');
  const confirm = iconOnly(el('button'),'copy','Crear copia'); confirm.type = 'submit';
  content.append(el('p','','Se creará una lista nueva con los productos de esta compra, sin importes ni marcas.'),confirm);
  modal(content,title,{trigger,host});
  listen(content,'submit',async event => {
    event.preventDefault(); confirm.disabled = true;
    try { await copy(); } finally { confirm.disabled = false; }
  });
}

export function formModal(form,title,id) {
  const host = form.parentElement;
  const trigger = iconOnly(el('button'),'plus',title); trigger.type = 'button'; trigger.id = 'open-'+id;
  form.before(trigger);
  return {...modal(form,title,{id:id+'-dialog',trigger,host}),trigger};
}

export function appearance(button) {
  const content = el('div','stack');
  const update = detail => window.dispatchEvent(new CustomEvent('jogua-appearance',{detail}));
  const theme = el('button','appearance-switch','Modo oscuro'); theme.type = 'button'; theme.id = 'appearance-theme'; theme.setAttribute('role','switch');
  const track = el('span','switch-track'); track.setAttribute('aria-hidden','true'); theme.append(track);
  theme.addEventListener('click',() => update({theme:document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'}));
  const automaticLabel = el('label','inline-check','Usar tema del dispositivo'), automatic = el('input');
  automatic.type = 'checkbox'; automatic.id = 'appearance-system'; automaticLabel.prepend(automatic);
  automatic.addEventListener('change',() => update({theme:automatic.checked ? 'system' : document.documentElement.dataset.theme}));
  const sizes = el('fieldset','font-options'); sizes.id = 'appearance-fontSize'; sizes.append(el('legend','','Tamaño del texto'));
  const tags = el('div','font-tags');
  for (const [value,title] of [['small','Pequeño · 12 px'],['medium','Mediano · 16 px'],['large','Grande · 18 px']]) {
    const tag = el('button','chip',title); tag.type = 'button'; tag.dataset.fontSize = value;
    tag.addEventListener('click',() => update({fontSize:value})); tags.append(tag);
  }
  sizes.append(tags); content.append(theme,automaticLabel,sizes);
  content.append(el('p','appearance-preview','Así se verá el texto de tus listas y productos.'));
  const note = el('p','muted','Los cambios se aplican al instante y se guardan en este navegador.'); note.setAttribute('role','status'); content.append(note);
  const sync = () => {
    theme.setAttribute('aria-checked',String(document.documentElement.dataset.theme === 'dark'));
    automatic.checked = document.documentElement.dataset.themePreference === 'system';
    for (const tag of tags.children) tag.setAttribute('aria-pressed',String(tag.dataset.fontSize === document.documentElement.dataset.fontSize));
    if (document.documentElement.dataset.appearanceStorage === 'unavailable') note.textContent = 'El navegador no permite guardar la apariencia. El cambio se aplica a esta página.';
  };
  window.addEventListener('jogua-theme-change',sync); sync();
  modal(content,'Apariencia',{id:'appearance-dialog',trigger:button,beforeOpen:sync});
}
