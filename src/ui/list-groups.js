import { $,el,listen } from './common.js';
import { options } from './catalog.js';
import { quantity } from '../domain/template.js';
import { configureGroup,moveLine,removeLine,updateLine } from '../data/shopping.js';

function picker(title,rows,empty,value) {
  const label = el('label','',title), select = el('select');
  select.setAttribute('aria-label',title);
  options(select,rows,empty,value); label.append(select);
  return {label,select};
}
export function shopGroups(state,data,settle) {
  const groups = new Map();
  function group(item) {
    const key = item.storeId ?? null;
    if (groups.has(key)) return groups.get(key);
    const wrapper = el('section','shop-group'), head = el('div','section-head');
    head.append(el('h3','',state.stores.get(key) || 'Sin comercio'));
    wrapper.append(head);
    const details = el('details','group-options'); details.append(el('summary','','Medio de pago y promoción'));
    const form = el('form','form-grid');
    const peers = state.items.filter(line => (line.storeId ?? null) === key);
    const mixed = new Set(peers.map(line => JSON.stringify([line.paymentMethodId ?? null,line.promotionId ?? null,line.secondaryPromotionId ?? null]))).size > 1;
    if (mixed) details.append(el('p','warning','Este comercio tiene medios o promociones diferentes. Aplicá una configuración para unificarlos.'));
    const available = data.promotions.filter(r => r.active && (!r.storeIds.length || r.storeIds.includes(key)));
    const payments = picker('Medio de pago',data.paymentMethods.filter(r => r.active),'Sin especificar',item.paymentMethodId);
    const promo = picker('Promoción',available,'Sin promoción',item.promotionId);
    if (mixed) { payments.select.selectedIndex = -1; promo.select.selectedIndex = -1; }
    const extra = picker('Reintegro acumulable (opcional)',available.filter(r => r.type === 'cashback'),'Sin reintegro adicional',mixed ? null : item.secondaryPromotionId);
    const save = el('button','secondary','Aplicar al comercio');
    form.append(payments.label,promo.label,extra.label,save); details.append(form); wrapper.append(details);
    listen(form,'submit',async e => {
      e.preventDefault(); save.disabled = true;
      try { await settle(); await configureGroup(state.list.id,key,payments.select.value || null,promo.select.value || null,extra.select.value || null); location.reload(); }
      finally { save.disabled = false; }
    });
    const lines = el('div','group-lines'); wrapper.append(lines); $('#items').append(wrapper);
    groups.set(key,lines); return lines;
  }
  function editItem(item,onQty) {
    const details = el('details','item-options'), menu = el('summary','','Editar'); details.append(menu);
    menu.setAttribute('aria-label','Editar ' + item.nameSnapshot);
    const wrap = el('div','form-grid');
    const label = el('div','quantity-control','Cantidad'), qty = el('input'); qty.maxLength = 80; qty.value = item.qtyText ?? '';
    qty.setAttribute('aria-label','Cantidad de ' + item.nameSnapshot);
    const stepper = el('div','qty-step');
    for (const step of [-1,1]) {
      const control = el('button','secondary',step < 0 ? '−' : '+'); control.type = 'button';
      control.setAttribute('aria-label',(step < 0 ? 'Disminuir' : 'Aumentar') + ' cantidad de ' + item.nameSnapshot);
      listen(control,'click',() => {
        const parsed = quantity(qty.value);
        if (parsed.qty === null) throw new Error('Definí una cantidad numérica antes de ajustarla.');
        qty.value = [Math.max(0,parsed.qty+step).toLocaleString('es-PY',{useGrouping:false,maximumFractionDigits:10}),parsed.unit].filter(Boolean).join(' ');
        onQty(qty);
      });
      if (step > 0) stepper.append(qty);
      stepper.append(control);
    }
    label.append(stepper);
    listen(qty,'change',() => onQty(qty));
    const shop = picker('Comercio',data.stores.filter(r => r.active || r.id === item.storeId),'Sin comercio',item.storeId);
    listen(shop.select,'change',async () => { await settle(); await moveLine(state.list.id,item.id,shop.select.value || null); location.reload(); });
    const unitPrice = el('label','','Precio por unidad (Gs.)'), unitInput = el('input');
    unitInput.inputMode = 'numeric'; unitInput.value = item.unitPricePyg ?? ''; unitPrice.append(unitInput);
    const calculate = el('button','secondary','Aplicar precio unitario'); calculate.type = 'button';
    listen(calculate,'click',async () => {
      await settle();
      if (!unitInput.value.trim()) throw new Error('Ingresá un precio unitario.');
      await updateLine(state.list.id,item.id,{pricingMode:'unit',unitPricePyg:unitInput.value,qtyText:qty.value});
      location.reload();
    });
    const remove = el('button','secondary','Quitar producto'); remove.type = 'button';
    listen(remove,'click',async () => {
      if (window.confirm('¿Quitar «' + item.nameSnapshot + '» de esta lista?')) {
        await settle(); await removeLine(state.list.id,item.id); location.reload();
      }
    });
    wrap.append(label,shop.label,unitPrice,calculate,remove); details.append(wrap); return details;
  }
  return {group,editItem};
}
