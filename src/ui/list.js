import { formModal } from './dialogs.js';
import { overview, loadList, updateLine, addLine, saveSummaryScope } from '../data/shopping.js';
import { usualQuantity } from '../domain/template.js';
import { pyg, grossAmount } from '../domain/pricing.js';
import { $, el, listen, listUrl, report } from './common.js';
import { setupNewList } from './new-list.js';

import { quote } from '../domain/purchase.js';
import { catalogs } from '../data/catalog.js';
import { options } from './catalog.js';
import { listActions,historyUrl } from './checkout.js';
import { shopGroups } from './list-groups.js';
import { benefitLabel } from './benefits.js';
import { quantityInput,formatMoneyInput } from './inputs.js';

export async function shopping() {
  const { lists, templates } = await overview();
  setupNewList(templates);
  const id = new URL(location.href).searchParams.get('id') ?? lists[0]?.id;
  if (!id) { $('#no-list').hidden = false; return; }
  if (!location.search) history.replaceState(null,'',listUrl(id));
  const state = await loadList(id);
  if (!state.list) { $('#no-list').hidden = false; throw new Error('La lista solicitada no está en este dispositivo.'); }
  if (state.list.status === 'completed') { location.replace(historyUrl(id)); return; }
  if (state.list.status !== 'draft') { $('#no-list').hidden = false; throw new Error('La lista está archivada.'); }
  const data = await catalogs();
  $('#scope').value = state.list.summaryScope === 'bought' ? 'bought' : 'all';
  $('#shopping').hidden = false;
  $('#list-name').textContent = state.list.name;
  const container = $('#items');
  const rows = new Map();
  let category = '', undo;
  const groups = shopGroups(state,data,settle);
  function summary() {
    const full = quote(state.items,state.rules,state.list.plannedDate,state.ledger);
    for (const {item,price,warning,appliedRules} of full.lines) {
      const row = rows.get(item.id);
      if (!row) continue;
      row.querySelector('.line-benefit').textContent = [warning,appliedRules.length ? appliedRules.map(benefitLabel).join(' + ') + ' · Ahorro ' + pyg(price?.saving ?? null) : ''].filter(Boolean).join(' · ');
      row.querySelector('.item-quantity').textContent = item.qtyText || 'Cantidad pendiente';
    }
    const selected = state.items.filter(item => $('#scope').value !== 'bought' || item.purchased);
    const t = $('#scope').value === 'bought' ? quote(selected,state.rules,state.list.plannedDate,state.ledger).total : full.total;
    const known = selected.length > t.missing;
    $('#progress').textContent = state.items.filter(item => item.purchased).length + ' / ' + state.items.length;
    const breakdown = $('#breakdown');
    breakdown.replaceChildren();
    for (const [title,key] of [['Subtotal bruto','gross'],['Ahorro estimado','saving'],['Pago en caja estimado','checkout'],
      ['Reintegro esperado','cashback'],['Costo efectivo estimado','effective']]) {
      const row = el('div','total-row');
      const value = known ? t[key] : null;
      row.append(el('dt','',title),el('dd','',value === null && known ? 'Tipo por confirmar' : pyg(value)));
      breakdown.append(row);
    }
    $('#partial').textContent = t.missing ? 'Suma parcial · ' + t.missing + ' producto(s) sin importe.' : '';
    $('#running-total').textContent = known && t.checkout === null ? 'Tipo por confirmar' : pyg(known ? t.checkout : null);
    $('#running-label').textContent = 'Caja estimada · ' + ($('#scope').value === 'bought' ? 'marcados' : 'planificados') + (t.missing ? ' (parcial)' : '');
  }
  function filter() {
    const term = $('#search').value.trim().toLocaleLowerCase('es-PY');
    let visible = 0;
    for (const item of state.items) {
      const row = rows.get(item.id);
      row.hidden = (category && item.categoryId !== category) || ($('#hide-bought').checked && item.purchased) || !item.nameSnapshot.toLocaleLowerCase('es-PY').includes(term);
      if (!row.hidden) visible++;
    }
    for (const section of container.querySelectorAll('.shop-group')) section.hidden = !section.querySelector('.item:not([hidden])');
    $('#no-items').textContent = visible ? '' : state.items.length ? 'Sin coincidencias.' : 'Agregá el primer producto a tu lista.';
  }
  let pending = 0;
  let saveQueue = Promise.resolve();
  async function settle() {
    await saveQueue;
    if (container.querySelector(':invalid,[data-save-error]')) throw new Error('Corregí los cambios pendientes antes de continuar.');
  }
  window.addEventListener('jogua-before-update',event => event.detail.waitUntil(settle()));
  listActions(state.list,settle);
  function save(item, change, field, row, remember = true) {
    pending++;
    $('#saved').textContent = 'Guardando…';
    saveQueue = saveQueue.then(async () => {
      const stored = await updateLine(id,item.id,change);
      const key = Object.keys(change)[0];
      const before = item[key] ?? (key === 'qtyText' ? '' : null);
      const reversal = {[key]:before};
      if (key === 'grossPyg' && item.pricingMode === 'unit') Object.assign(reversal,{pricingMode:'unit',unitPricePyg:item.unitPricePyg});
      if (remember && before !== change[key]) {
        undo = () => {
          if (key === 'purchased') field.checked = before;
          else { field.value = before ?? ''; if (key === 'grossPyg') formatMoneyInput(field); }
          save(item,reversal,field,row,false);
        };
        $('#undo').disabled = false;
      }
      Object.assign(item,stored);
      if (key === 'qtyText' && item.pricingMode === 'unit') {
        row.querySelector('.amount').value = item.grossPyg ?? '';
        formatMoneyInput(row.querySelector('.amount'));
      }
      row.classList.toggle('bought',item.purchased);
      summary(); filter();
      field.removeAttribute('data-save-error');
    }).catch(error => {
      field.dataset.saveError = 'true';
      report(error);
    }).finally(() => {
      pending--;
      if (!pending) $('#saved').textContent = container.querySelector(':invalid,[data-save-error]') ? 'Hay cambios sin guardar.' : 'Guardado en este dispositivo';
    });
  }
  window.addEventListener('beforeunload', event => {
    if (pending || container.querySelector(':invalid,[data-save-error]')) { event.preventDefault(); event.returnValue = ''; }
  });
  function drawItem(item) {
    const row = el('div','item' + (item.purchased ? ' bought' : ''));
    const checkLabel = el('label','check');
    const check = el('input'); check.type = 'checkbox'; check.checked = item.purchased;
    check.setAttribute('aria-label','Marcar ' + item.nameSnapshot);
    checkLabel.append(check);
    const copy = el('div','row-copy');
    copy.append(el('strong','',item.nameSnapshot), el('small','muted item-quantity',item.qtyText));
    const benefit = el('small','line-benefit');
    copy.append(benefit);
    const amount = el('input','amount');
    amount.inputMode = 'numeric'; amount.placeholder = 'Importe Gs.'; amount.value = item.grossPyg ?? '';
    amount.setAttribute('aria-label','Importe total en guaraníes de ' + item.nameSnapshot);
    listen(amount,'input', () => {
      try {
        const value = grossAmount(amount.value);
        amount.setCustomValidity(''); save(item,{ grossPyg:value },amount,row);
      } catch (error) {
        amount.setCustomValidity(error.message);
        $('#saved').textContent = 'Corregí el importe para guardarlo.';
        report(error);
      }
    });
    listen(check,'change', () => save(item,{ purchased:check.checked },check,row));
    row.append(checkLabel,copy,amount,groups.editItem(item,field => save(item,{qtyText:field.value},field,row)));
    groups.group(item).append(row); rows.set(item.id,row);
  }
  listen($('#undo'),'click',async () => {
    await settle(); const action = undo; undo = null; $('#undo').disabled = true; action?.();
  });
  listen($('#hide-bought'),'change',filter);
  listen($('#supermarket'),'change',() => { document.body.classList.toggle('supermarket',$('#supermarket').checked); filter(); });
  const categoryBar = $('#category-filter');
  for (const cat of [{id:'',name:'Todos'},...data.categories.filter(c => c.active || state.items.some(i => i.categoryId === c.id))]) {
    const chip = el('button','chip',cat.name); chip.type = 'button'; chip.setAttribute('aria-pressed',String(!cat.id));
    listen(chip,'click',() => {
      category = cat.id; for (const entry of categoryBar.children) entry.setAttribute('aria-pressed',String(entry === chip)); filter();
    }); categoryBar.append(chip);
  }
  state.items.forEach(drawItem);
  filter(); summary();
  listen($('#scope'),'change',() => {
    summary();
    const scope = $('#scope').value;
    pending++;
    saveQueue = saveQueue.then(async () => { await saveSummaryScope(id,scope); state.list.summaryScope = scope; })
      .catch(error => { $('#scope').value = state.list.summaryScope ?? 'all'; summary(); report(error); }).finally(() => { pending--; });
  });
  listen($('#search'),'input',filter);
  const form = $('#add-line');
  const adding = formModal(form,'Agregar producto','add-line');
  quantityInput(form.elements.quantity);
  options(form.elements.productId,data.products.filter(r => r.active),'Producto manual');
  options(form.elements.storeId,data.stores.filter(r => r.active),'Sin comercio');
  listen(form.elements.productId,'change',() => {
    const item = data.products.find(r => r.id === form.elements.productId.value);
    form.elements.product.readOnly = Boolean(item);
    form.elements.product.value = item?.name || '';
    form.elements.quantity.value = usualQuantity(item);
    form.elements.storeId.value = item?.preferredStoreId || '';
  });
  listen(form,'submit',async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]'); button.disabled = true;
    try {
      await saveQueue;
      await addLine(id,form.elements.product.value,form.elements.quantity.value.trim(),{productId:form.elements.productId.value,storeId:form.elements.storeId.value});
      const fresh = await loadList(id);
      for (const item of fresh.items) if (!rows.has(item.id)) { state.items.push(item); drawItem(item); }
      form.reset(); form.elements.product.readOnly = false; $('#search').value = ''; filter(); summary(); adding.dialog.close(); $('#saved').textContent = 'Producto agregado.';
    } finally { button.disabled = false; }
  });
}
