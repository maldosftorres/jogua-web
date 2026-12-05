import { $,el,listen } from './common.js';
import { overview,loadList } from '../data/shopping.js';
import { catalogs } from '../data/catalog.js';
import { priceData } from '../data/insights.js';
import { options } from './catalog.js';
function runComparison(input) {
  return new Promise((resolve,reject) => {
    const worker = new Worker(new URL('../domain/compare-worker.js',import.meta.url),{type:'module'});
    const cleanup = () => { worker.terminate(); window.removeEventListener('pagehide',cleanup); };
    window.addEventListener('pagehide',cleanup,{once:true});
    worker.onmessage = ({data}) => { cleanup(); if(data.error) reject(new Error(data.error)); else resolve(data); };
    worker.onerror = () => { cleanup(); reject(new Error('No se pudo calcular la comparación. Volvé a intentarlo.')); };
    worker.postMessage(input);
  });
}
import { businessDate } from '../domain/purchase.js';
import { pyg } from '../domain/pricing.js';
import { benefitLabel } from './benefits.js';

export async function comparePage() {
  const {lists} = await overview(), data = await catalogs();
  options($('#compare-list'),lists,null);
  options($('#compare-payment'),data.paymentMethods.filter(row => row.active),'Todos los medios');
  $('#compare-date').value = businessDate();
  if (!lists.length) { $('#compare-results').append(el('p','muted','Creá una lista para comparar sus productos.')); $('#compare-submit').disabled = true; return; }
  $('#compare-date').value = lists[0].plannedDate;
  listen($('#compare-list'),'change',() => { $('#compare-date').value = lists.find(row => row.id === $('#compare-list').value).plannedDate; });
  listen($('#compare-form'),'submit',async event => {
    event.preventDefault(); const button = $('#compare-submit'); button.disabled = true;
    try {
      const state = await loadList($('#compare-list').value);
      if (state.list?.status !== 'draft') throw new Error('La lista ya no está abierta. Actualizá esta página.');
      const current = await catalogs();
      const payments = [{id:null,name:'Sin especificar'},...current.paymentMethods.filter(row => row.active)].filter(row => !$('#compare-payment').value || row.id === $('#compare-payment').value);
      const stores = current.stores.filter(row => row.active);
      if (state.items.some(item => !item.storeId)) stores.push({id:null,name:'Sin comercio'});
      $('#compare-results').replaceChildren(el('p','muted','Calculando alternativas…'));
      const {scenarios,split} = await runComparison({items:state.items,stores,payments,rules:current.promotions,prices:await priceData(),ledger:state.ledger,date:$('#compare-date').value});
      const box = $('#compare-results'); box.replaceChildren();
      const complete = scenarios.filter(row => row.complete);
      box.append(el('p','muted',complete.length ? 'Ordenadas por costo estimado entre canastas completas. Los precios históricos pueden haber cambiado; revisá las fechas.' : 'Faltan precios o condiciones. No hay una canasta completa para recomendar.'));
      if (!state.items.length) { box.append(el('p','muted','La lista no tiene productos.')); return; }
      if (scenarios.length > 120) box.append(el('p','muted','Se muestran las primeras 120 de '+scenarios.length+' canastas completas o parciales. Filtrá por medio de pago para reducir las alternativas.'));
      if (split?.complete) {
        const card = el('article','card stack');
        card.append(el('h2','','Compra repartida entre comercios'),el('p','', 'Caja: '+pyg(split.total.checkout)+' · Reintegro: '+pyg(split.total.cashback)+' · Costo estimado: '+pyg(split.total.effective)),
          el('p','muted',split.exact ? 'Mejor combinación entre las alternativas y precios conocidos. No incluye transporte.' : 'Propuesta aproximada para esta canasta grande. No garantiza el mínimo global ni incluye transporte.'));
        const detail = el('details'); detail.append(el('summary','','Ver reparto propuesto'));
        for (const line of split.lines) {
          const item = line.item, shop = stores.find(row => row.id === item.storeId)?.name || 'Sin comercio', payment = payments.find(row => row.id === item.paymentMethodId)?.name || 'Sin especificar';
          detail.append(el('p','receipt-line',item.nameSnapshot+' · '+shop+' · '+payment+' · '+pyg(item.grossPyg)+' · '+(line.appliedRules.map(rule => rule.name).join(' + ') || 'Sin promoción')+' · '+(item.priceEvidence?.date || 'Importe de lista')+(item.priceEvidence?.stale ? ' · Precio de más de 30 días' : '')+(line.warning ? ' · '+line.warning : '')));
        }
        card.append(detail); box.append(card);
      } else box.append(el('p','warning','No hay precios suficientes para completar una compra repartida.'));
      for (const row of scenarios.slice(0,120)) {
        const card = el('article','card stack');
        card.append(el('h2','',row.store.name+' · '+row.payment.name),el('p','muted',row.rule ? row.rule.name+' · '+benefitLabel(row.rule)+(row.secondary ? ' + '+row.secondary.name+' · '+benefitLabel(row.secondary) : '') : 'Sin promoción'),
          el('p',row.complete ? '' : 'warning',row.coverage+'/'+row.count+' productos con importe · '+(row.complete ? 'Canasta completa' : 'Canasta incompleta')),
          el('p','','Caja: '+pyg(row.total.checkout)+' · Reintegro: '+pyg(row.total.cashback)+' · Costo estimado'+(row.complete ? ': ' : ' parcial: ')+pyg(row.total.effective)));
        if (row.oldest) card.append(el('p',row.stale ? 'warning' : 'muted','Precio histórico más antiguo utilizado: '+row.oldest+(row.stale ? ' · Tiene más de 30 días.' : '')));
        const detail = el('details'); detail.append(el('summary','','Ver precios y condiciones'));
        for (const line of row.lines) detail.append(el('p','receipt-line',line.item.nameSnapshot+' · '+pyg(line.item.grossPyg)+' · '+(line.item.priceEvidence ? line.item.priceEvidence.source+(line.item.priceEvidence.date ? ' del '+line.item.priceEvidence.date : '') : 'Sin precio comparable')+(line.warning ? ' · '+line.warning : '')));
        card.append(detail); box.append(card);
      }
    } finally { button.disabled = false; }
  });
}
