import { $,el,listen } from './common.js';
import { historyData } from '../data/purchases.js';
import { priceData } from '../data/insights.js';
import { catalogs } from '../data/catalog.js';
import { statistics,normalizedQuantity } from '../domain/insights.js';
import { businessDate } from '../domain/purchase.js';
import { alertPreferences } from '../data/preferences.js';
import { pyg } from '../domain/pricing.js';
import { options } from './catalog.js';

export async function analyticsPage() {
  const alerts = await alertPreferences();
  const {receipts,budget} = await historyData(), data = await catalogs(), prices = await priceData();
  $('#stats-month').value = businessDate().slice(0,7);
  options($('#price-product'),data.products,'Elegí un producto');
  function chart(title,rows) {
    const section = el('section','card'); section.append(el('h2','',title));
    if (!rows.length) section.append(el('p','muted','Sin compras registradas.'));
    const maximum = Math.max(1,...rows.map(row => row.value));
    for (const row of rows) {
      const label = el('div','total-row'); label.append(el('span','',row.name),el('strong','',pyg(row.value)));
      const bar = el('meter'); bar.min = 0; bar.max = maximum; bar.value = row.value; bar.setAttribute('aria-label',row.name+' · '+pyg(row.value));
      section.append(label,bar);
    }
    return section;
  }
  function render() {
    const month = $('#stats-month').value;
    const result = statistics(receipts,month), box = $('#stats-results'); box.replaceChildren();
    const summary = el('section','card'); summary.append(el('h2','','Resumen '+(month || 'histórico')),el('p','muted',result.count+' compra(s) cerrada(s)'));
    for (const [title,value] of [['Pago en caja',result.total.checkout],['Descuento directo',result.total.direct],['Reintegro recibido',result.total.received],['Reintegro pendiente',result.total.pending],['Devoluciones recibidas',result.total.refunds],['Gasto neto confirmado',result.total.net]]) {
      const row = el('p','total-row'); row.append(el('span','',title),el('strong','',pyg(value))); summary.append(row);
    }
    if (budget != null && month) {
      const remaining = budget-result.total.net;
      summary.append(el('p',remaining < 0 ? 'warning' : '',remaining < 0 ? 'Presupuesto superado por '+pyg(-remaining) : 'Presupuesto disponible: '+pyg(remaining)));
      if (remaining >= 0 && result.total.net > 0 && alerts.budgetPercent != null && result.total.net >= budget*alerts.budgetPercent/100) summary.append(el('p','warning','Ya usaste al menos el '+alerts.budgetPercent+' % del presupuesto mensual.'));
    }
    box.append(summary,chart('Gasto por categoría',result.categories),chart('Gasto por comercio',result.stores),chart('Gasto por medio de pago',result.payments),chart('Evolución mensual del gasto confirmado',result.months));
  }
  listen($('#stats-month'),'change',render);
  listen($('#price-product'),'change',() => {
    const box = $('#price-trend'); box.replaceChildren();
    const entries = prices.filter(row => row.productId === $('#price-product').value).sort((a,b) => a.purchaseDate.localeCompare(b.purchaseDate));
    if (!entries.length) box.append(el('p','muted','Sin precios registrados para este producto.'));
    const previous = new Map();
    for (const row of entries) {
      const normalized = normalizedQuantity(row.quantity,row.unit), shop = data.stores.find(s => s.id === row.storeId)?.name || 'Sin comercio';
      const unitPrice = normalized ? row.grossPyg/normalized.qty : null;
      const key = row.storeId+'/'+normalized?.unit, prior = previous.get(key);
      const change = unitPrice != null && prior > 0 ? ' · '+((unitPrice/prior-1)*100).toLocaleString('es-PY',{maximumFractionDigits:1})+' % frente al anterior del mismo comercio' : '';
      box.append(el('p','receipt-line',row.purchaseDate+' · '+shop+' · '+(unitPrice == null ? pyg(row.grossPyg)+' por línea; unidad sin definir' : pyg(Math.round(unitPrice))+'/'+normalized.unit)+change));
      if (unitPrice != null) previous.set(key,unitPrice);
    }
  });
  render();
}
