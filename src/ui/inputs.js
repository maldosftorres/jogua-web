import { grossAmount,moneyText } from '../domain/pricing.js';
import { quantity } from '../domain/template.js';
import { uppercase } from '../domain/text.js';

const moneySelector = 'input[inputmode="numeric"]:not([type="number"])';
export function formatMoneyInput(input) {
  try { input.value = moneyText(input.value); } catch { /* Keep invalid input visible for correction. */ }
}
export function formatMoneyInputs(root = document) {
  if (root.matches?.(moneySelector)) formatMoneyInput(root);
  for (const input of root.querySelectorAll?.(moneySelector) ?? []) formatMoneyInput(input);
}
export function setupInputs() {
  const previous = new WeakMap();
  document.addEventListener('beforeinput',event => {
    if (event.target.matches?.(moneySelector)) previous.set(event.target,event.target.value);
  },true);
  document.addEventListener('input',event => {
    const input = event.target;
    if (!input.matches?.(moneySelector) || event.isComposing) return;
    const before = input.value, position = input.selectionStart;
    try {
      const typed = /^(?:delete)/.test(event.inputType || '') || event.inputType === 'insertText' && /^\d$/.test(event.data ?? '');
      const prior = previous.get(input);
      const groupedBefore = prior === '' || /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(prior ?? '');
      const candidate = typed && groupedBefore ? before.replaceAll('.','') : before;
      grossAmount(candidate);
      const digitsBefore = before.slice(0,position).replace(/\D/g,'').length;
      input.value = moneyText(candidate);
      let caret = 0, digits = 0;
      while (caret < input.value.length && digits < digitsBefore) if (/\d/.test(input.value[caret++])) digits++;
      input.setSelectionRange(caret,caret);
    } catch { /* Domain validation reports invalid or fractional amounts. */ }
  },true);
  document.addEventListener('focusout',event => {
    if (event.target.matches?.(moneySelector)) formatMoneyInput(event.target);
  });
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) formatMoneyInputs(node);
  }).observe(document.body,{childList:true,subtree:true});
}

const units = [['KG','KILOGRAMOS'],['G','GRAMOS'],['L','LITROS'],['ML','MILILITROS'],
  ['UNIDAD','UNIDAD'],['PAQUETE','PAQUETE'],['TIRA','TIRA']];
const canonicalUnit = unit => ({UNIDADES:'UNIDAD',PAQUETES:'PAQUETE',TIRAS:'TIRA'}[uppercase(unit ?? '')] ?? uppercase(unit ?? ''));
// Keep the original named input as the form value. All visible editing happens
// through a number and predefined unit buttons, including undo and form reset.
export function quantityInput(input, title) {
  const original = input.value;
  const parent = input.parentElement;
  title ||= input.getAttribute('aria-label') || (parent?.tagName === 'LABEL' ? parent.textContent.trim() : 'Cantidad');
  const group = document.createElement('fieldset'); group.className = 'quantity-picker';
  const legend = document.createElement('legend'); legend.textContent = title;
  const numeric = document.createElement('input'); numeric.type = 'text'; numeric.inputMode = 'decimal';
  numeric.maxLength = 30; numeric.placeholder = 'Ej. 1 o 0,5'; numeric.setAttribute('aria-label',title);
  const stepper = document.createElement('div'); stepper.className = 'qty-step';
  const tags = document.createElement('div'); tags.className = 'unit-tags'; tags.setAttribute('role','group');
  tags.setAttribute('aria-label','Unidad de medida · '+title);
  const note = document.createElement('small'); note.className = 'muted';
  if (parent?.tagName === 'LABEL') parent.replaceWith(group); else input.replaceWith(group);
  input.type = 'hidden'; input.removeAttribute('aria-label'); input.removeAttribute('placeholder');
  group.append(legend,input,stepper,tags,note);
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
  let selected = '', pendingText = false;
  function sync() {
    const value = nativeValue.get.call(input), parsed = quantity(value);
    numeric.value = parsed.qty == null ? '' : String(parsed.qty).replace('.',',');
    selected = canonicalUnit(parsed.unit) || (value ? '' : 'UNIDAD');
    pendingText = Boolean(value && parsed.qty == null);
    note.textContent = pendingText ? 'Cantidad anterior: '+value+'. Elegí cantidad y unidad para corregirla.' : '';
    numeric.setCustomValidity(''); paint();
  }
  function paint() {
    for (const tag of tags.children) tag.setAttribute('aria-pressed',String(tag.dataset.unit === selected));
  }
  function commit(report = true) {
    const text = numeric.value.trim();
    const parsed = quantity(text);
    if (text && (parsed.qty == null || parsed.unit != null || !selected)) {
      numeric.setCustomValidity('Ingresá solo la cantidad numérica y elegí una unidad.');
      if (report) numeric.reportValidity(); return;
    }
    if (!text && pendingText) return;
    numeric.setCustomValidity(''); pendingText = false; note.textContent = '';
    const next = text ? String(parsed.qty).replace('.',',')+' '+selected : '';
    if (nativeValue.get.call(input) === next) return;
    nativeValue.set.call(input,next);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  for (const step of [-1,1]) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary';
    button.textContent = step < 0 ? '−' : '+';
    button.setAttribute('aria-label',(step < 0 ? 'Disminuir' : 'Aumentar')+' '+title);
    button.addEventListener('click',() => {
      const parsed = quantity(numeric.value);
      if (numeric.value && (parsed.qty == null || parsed.unit)) { commit(); return; }
      numeric.value = String(Math.max(0,(parsed.qty ?? 0)+step)).replace('.',',');
      selected ||= 'UNIDAD'; paint(); commit();
    });
    if (step > 0) stepper.append(numeric);
    stepper.append(button);
  }
  for (const [unit,name] of units) {
    const tag = document.createElement('button'); tag.type = 'button'; tag.className = 'chip';
    tag.textContent = unit; tag.dataset.unit = unit; tag.setAttribute('aria-label',unit === name ? name : unit+' · '+name);
    tag.addEventListener('click',() => { selected = unit; paint(); commit(); }); tags.append(tag);
  }
  Object.defineProperty(input,'value',{configurable:true,get() { return nativeValue.get.call(input); },
    set(value) { nativeValue.set.call(input,value); sync(); }});
  Object.defineProperty(input,'disabled',{configurable:true,get() { return group.disabled; },set(value) { group.disabled = value; }});
  numeric.addEventListener('change',() => commit());
  numeric.addEventListener('input',() => commit(false));
  input.form?.addEventListener('reset',() => queueMicrotask(() => { input.value = original; }));
  sync();
  return group;
}
