import { modal,copyModal } from './dialogs.js';
import { iconOnly,$,el,listen,listUrl } from './common.js';
import { historyData,repeatList,recordCashback } from '../data/purchases.js';
import { recordRefund } from '../data/refunds.js';
import { expectedCashback,refundTotal,confirmedCost } from '../domain/receipts.js';
import { businessDate } from '../domain/purchase.js';
import { pyg } from '../domain/pricing.js';
import { benefitLabel } from './benefits.js';

export async function historyPage() {
  const {receipts} = await historyData();
  const box = $('#receipts');
  const selected = new URL(location.href).searchParams.get('lista');
  const groups = new Map();
  for (const r of receipts) {
    if (selected && r.listId !== selected) continue;
    if (!groups.has(r.listId)) groups.set(r.listId,[]);
    groups.get(r.listId).push(r);
  }
  const category = $('#history-category');
  const names = new Set(receipts.flatMap(r => r.itemsSnapshot.map(item => item.categoryName ?? 'Sin categoría')));
  for (const name of [...names].sort()) category.append(new Option(name,name));
  function render() {
    const search = $('#history-search').value.trim().toLocaleLowerCase('es-PY');
    box.replaceChildren();
    for (const [id,rows] of groups) {
      if ($('#history-date').value && rows[0].purchaseDate !== $('#history-date').value) continue;
      const matches = rows.filter(r => !category.value || r.itemsSnapshot.some(i => (i.categoryName ?? 'Sin categoría') === category.value)).filter(r => [r.listName,r.storeName,...r.itemsSnapshot.map(i => i.nameSnapshot)].join(' ').toLocaleLowerCase('es-PY').includes(search));
      if (!matches.length) continue;
      const card = el('section','card'); card.append(el('h2','',rows[0].listName),el('small','muted',rows[0].purchaseDate.split('-').reverse().join('/')));
      for (const r of matches) {
        const detail = el('details','receipt'); detail.open = Boolean(selected);
        detail.append(el('summary','',r.storeName + ' · ' + pyg(r.checkoutPyg)));
        detail.append(el('p','muted','Medio de pago · ' + r.paymentName));
        const dl = el('dl','totals');
        for (const [key,val] of [['Subtotal',r.grossPyg],['Descuento en caja',r.directDiscountPyg],['Pagado en caja',r.checkoutPyg],
          ['Reintegro esperado vigente',expectedCashback(r)],['Reintegro recibido',r.receivedCashbackPyg],['Devoluciones recibidas',refundTotal(r)],['Costo neto confirmado',confirmedCost(r)]]) {
          const line = el('div','total-row'); line.append(el('dt','',key),el('dd','',pyg(val))); dl.append(line);
        }
        detail.append(dl);
        for (const item of r.itemsSnapshot) {
          const line = el('p','receipt-line');
          const applied = r.rulesSnapshot.filter(rule => [item.promotionId,item.secondaryPromotionId].includes(rule.id));
          const rule = applied[0];
          line.append(el('span','',item.nameSnapshot + (item.qtyText ? ' · ' + item.qtyText : '')),el('strong','',pyg(item.grossPyg)));
          if (rule) line.append(el('small','muted',applied.map(row => row.name+' · '+benefitLabel(row)).join(' + ') + ' · Ahorro ' + pyg(item.price.saving)));
          detail.append(line);
        }
        if (r.expectedCashbackPyg > 0) {
          const form = el('form','buttons'), label = el('label','','Total recibido (Gs.)'), input = el('input');
          input.inputMode = 'numeric'; input.required = true; input.value = r.receivedCashbackPyg;
          const save = iconOnly(el('button','','Guardar reintegro'),'save'); label.append(input); form.append(label,save);
          const trigger = iconOnly(el('button','secondary'),'plus','Registrar reintegro'); trigger.type = 'button'; detail.append(trigger);
          modal(form,'Registrar reintegro',{trigger,host:detail});
          listen(form,'submit',async e => {
            e.preventDefault(); save.disabled = true;
            try { await recordCashback(r.id,input.value,r.receivedCashbackPyg); location.reload(); } finally { save.disabled = false; }
          });
        }
        const returns = el('div');
        const returnButton = iconOnly(el('button','secondary'),'plus','Registrar devolución'); returnButton.type = 'button'; detail.append(returnButton);
        returns.append(el('p','muted','Registrá el dinero devuelto por el comercio y el reintegro pendiente cancelado. El ajuste se atribuye al mes de compra. Los topes se liberan por separado en Topes cuando las condiciones lo permiten.'));
        for (const refund of r.refunds ?? []) returns.append(el('p','receipt-line',refund.date+' · '+pyg(refund.amountPyg)+' · '+refund.note+' · Reintegro cancelado: '+pyg(refund.cancelledCashbackPyg)));
        const refundForm = el('form','form-grid'), controls = {};
        for (const [key,title,type,value] of [['amountPyg','Dinero devuelto (Gs.)','text',''],['cancelledCashbackPyg','Reintegro pendiente cancelado (Gs.)','text','0'],['date','Fecha de devolución','date',businessDate()],['note','Motivo de devolución','text','']]) {
          const label = el('label','',title), control = el('input');
          control.type = type; control.value = value; control.required = true;
          if (key.endsWith('Pyg')) control.inputMode = 'numeric';
          if (key === 'note') control.maxLength = 120;
          label.append(control); refundForm.append(label); controls[key] = control;
        }
        const saveRefund = iconOnly(el('button','secondary','Guardar devolución'),'save'), operationId = crypto.randomUUID();
        refundForm.append(saveRefund); returns.append(refundForm); modal(returns,'Registrar devolución',{trigger:returnButton,host:detail});
        listen(refundForm,'submit',async event => {
          event.preventDefault(); saveRefund.disabled = true;
          try {
            await recordRefund(r.id,Object.fromEntries(Object.entries(controls).map(([key,control]) => [key,control.value])),r.refunds?.length ?? 0,operationId);
            location.reload();
          } finally { saveRefund.disabled = false; }
        });
        card.append(detail);
      }
      const repeat = iconOnly(el('button','secondary','Repetir compra'),'repeat');
      copyModal(repeat,'Repetir compra',async () => location.assign(listUrl(await repeatList(id))),card);
      card.append(repeat); box.append(card);
    }
    if (!box.children.length) box.append(el('p','card muted','No hay compras cerradas para esta vista.'));
  }
  listen(category,'change',render);
  listen($('#history-search'),'input',render); listen($('#history-date'),'change',render); render();
}
