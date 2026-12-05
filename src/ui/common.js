import { setupInputs } from './inputs.js';
import { appearance } from './dialogs.js';
export const root = new URL('../../', import.meta.url);
export const url = path => new URL(path, root).href;
export const listUrl = id => url('pages/lista.html?id=' + encodeURIComponent(id));
export const $ = selector => document.querySelector(selector);
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  svg.setAttribute('class','icon');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href',url('assets/img/icons.svg#' + name));
  svg.append(use);
  return svg;
}
export function iconOnly(node,glyph,label = node.getAttribute('aria-label') || node.textContent.trim()) {
  node.classList.add('icon-button');
  node.setAttribute('aria-label',label); node.title = label;
  node.replaceChildren(icon(glyph));
  return node;
}
export function report(error) {
  const box = $('dialog[open] [data-dialog-error]') || $('#error');
  box.hidden = false;
  box.textContent = error?.name === 'QuotaExceededError' ? 'El dispositivo no tiene espacio para guardar.' : error?.message || 'Ocurrió un error al acceder a los datos locales.';
  box.scrollIntoView({block:'nearest'});
}
export function listen(node, event, fn) {
  node.addEventListener(event, async e => {
    if (event === 'submit' || event === 'click') node.dataset.saving = 'true';
    try { for (const box of document.querySelectorAll('#error,[data-dialog-error]')) box.hidden = true; await fn(e); } catch (error) { report(error); } finally { delete node.dataset.saving; }
  });
}
export function linkRow(href, glyph, title, subtitle) {
  const link = el('a','link-row');
  link.href = href;
  const tile = el('span','icon-tile');
  tile.append(icon(glyph));
  const copy = el('span','row-copy');
  copy.append(el('strong','',title), el('small','muted',subtitle));
  link.append(tile,copy,icon('chevron'));
  return link;
}
export function initShell() {
  setupInputs();
  const routes = [['home','Inicio','index.html','home'],['list','Lista','pages/lista.html','list'],
    ['benefits','Descuentos','pages/descuentos.html','tag'],['more','Más','pages/mas.html','grid']];
  const head = $('.site-head');
  const brand = el('a','brand','Joguá');
  brand.href = url('index.html');
  brand.prepend(icon('cart'));
  const headerInner = el('div','head-inner');
  headerInner.append(brand);
  const theme = el('button','theme-toggle'); theme.type = 'button';
  iconOnly(theme,'appearance','Apariencia'); appearance(theme); headerInner.append(theme);
  head.append(headerInner);
  const nav = $('nav');
  for (const [id,title,path,glyph] of routes) {
    const a = el('a','nav-link',title);
    a.href = url(path); a.prepend(icon(glyph));
    if ((['catalog','history','limits','compare','analytics'].includes(document.body.dataset.page) ? 'more' : document.body.dataset.page) === id) a.setAttribute('aria-current','page');
    nav.append(a);
  }
  window.addEventListener('jogua-db-blocked', () => report(new Error('Cerrá las otras pestañas de Joguá y volvé a abrir la aplicación.')));
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  for (const node of document.querySelectorAll('[data-action-icon]')) iconOnly(node,node.dataset.actionIcon);
}
export function setupOffline() {
  const note = $('#offline');
  if (!('serviceWorker' in navigator)) { note.textContent = 'Modo sin conexión no disponible'; return; }
  let waiting = false;
  const show = () => { note.textContent = (navigator.onLine ? 'Disponible sin conexión' : 'Estás sin conexión')+(waiting ? ' · Actualización lista: cerrá todas las pestañas de Joguá y volvé a abrir.' : ''); };
  navigator.serviceWorker.register(url('sw.js')).then(reg => {
    const observe = () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange',() => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) { waiting = true; show(); }
      });
    };
    waiting = Boolean(reg.waiting);
    reg.addEventListener('updatefound',observe); observe();
    const installing = reg.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && !reg.active) note.textContent = 'Preparación offline incompleta. Volvé a abrir con conexión.';
    });
    return navigator.serviceWorker.ready;
  }).then(() => {

    show(); window.addEventListener('online', show); window.addEventListener('offline', show);
  }).catch(() => { note.textContent = 'Preparación offline incompleta'; });
}
