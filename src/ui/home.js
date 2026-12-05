import { overview, loadList, reopenArchived } from '../data/shopping.js';
import { alertPreferences } from '../data/preferences.js';
import { pyg } from '../domain/pricing.js';
import { iconOnly,$, el, linkRow, listUrl, listen } from './common.js';
import { setupNewList } from './new-list.js';

import { quote } from '../domain/purchase.js';
import { expectedCashback,confirmedCost } from '../domain/receipts.js';
import { historyData } from '../data/purchases.js';

export async function home() {
  const alerts = await alertPreferences();
  const { lists, templates, archived } = await overview();
  setupNewList(templates);
  const now = new Date();
  const opts = { timeZone:'America/Asuncion', year:'numeric', month:'long' };
  $('#month').textContent = new Intl.DateTimeFormat('es-PY',opts).format(now);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{ ...opts, month:'2-digit' }).formatToParts(now).map(p => [p.type,p.value]));
  const prefix = parts.year + '-' + parts.month;
  const {receipts:monthReceipts,budget} = await historyData(prefix);
  const spent = monthReceipts.reduce((sum,r) => sum+confirmedCost(r),0);
  const pending = monthReceipts.reduce((sum,r) => sum+expectedCashback(r)-r.receivedCashbackPyg,0);
  $('#spent').textContent = monthReceipts.length ? pyg(spent) : 'Sin compras';
  $('#cashback').textContent = monthReceipts.length ? pyg(pending) : '—';
  $('#available').textContent = budget === null ? 'Sin definir' : pyg(budget-spent);
  if (budget != null && spent > 0 && alerts.budgetPercent != null && spent >= budget*alerts.budgetPercent/100) $('#budget-alert').textContent = spent > budget ? 'Superaste el presupuesto por '+pyg(spent-budget)+'.' : 'Ya usaste al menos el '+alerts.budgetPercent+' % del presupuesto.';
  let sum = 0, priced = 0, missing = 0;
  for (const list of lists.filter(row => row.plannedDate.startsWith(prefix))) {
    const { items, rules,ledger } = await loadList(list.id);
    const amount = quote(items,rules,list.plannedDate,ledger).total;
    priced += items.length - amount.missing;
    missing += amount.missing;
    sum += amount.effective;
  }
  $('#estimate').textContent = priced ? pyg(sum) + (missing ? ' (parcial)' : '') : 'Sin importes';
  $('#archive-box').hidden = !archived.length;
  for (const list of archived) {
    const row = el('div','catalog-row'); row.append(el('strong','row-copy',list.name));
    const restore = iconOnly(el('button','secondary','Recuperar'),'restore');
    listen(restore,'click',async () => { await reopenArchived(list.id); location.assign(listUrl(list.id)); });
    row.append(restore); $('#archived-lists').append(row);
  }
  const recent = $('#recent');
  recent.replaceChildren();
  if (!lists.length) {
    recent.append(el('p','muted','Todavía no tenés listas. Creá una para tu próxima compra o importá tu plantilla.'));
    return;
  }
  const active = lists[0];
  const { items } = await loadList(active.id);
  $('#active-list').append(linkRow(listUrl(active.id),'basket',active.name,
    items.filter(item => item.purchased).length + ' de ' + items.length + ' productos marcados'));
  $('#active').hidden = false;
  for (const list of lists) {
    const date = list.plannedDate.split('-').reverse().join('/');
    recent.append(linkRow(listUrl(list.id),'list',list.name,date));
  }
}
