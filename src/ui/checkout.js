import { $,el,url,listen,listUrl } from './common.js';
import { previewCheckout,finishPurchase,repeatList } from '../data/purchases.js';
import { editList,archiveList } from '../data/shopping.js';
import { businessDate } from '../domain/purchase.js';
import { pyg } from '../domain/pricing.js';

export const historyUrl = id => url('pages/historial.html?lista=' + encodeURIComponent(id));
export function listActions(list,settle) {
  const id = list.id, dialog = $('#close-dialog'), options = $('#list-options');
  let preview;
  options.elements.name.value = list.name; options.elements.date.value = list.plannedDate;
  listen(options,'submit',async e => {
    e.preventDefault(); await settle(); await editList(id,options.elements.name.value,options.elements.date.value); location.reload();
  });
  listen($('#archive'),'click',async () => {
    if (!window.confirm('¿Archivar esta lista y quitarla de las compras activas?')) return;
    await settle(); await archiveList(id); location.assign(url('index.html'));
  });
  listen($('#repeat'),'click',async e => {
    const button = e.currentTarget; button.disabled = true;
    try { await settle(); location.assign(listUrl(await repeatList(id))); } finally { button.disabled = false; }
  });
  let revision = 0;
  async function review() {
    const current = ++revision;
    preview = null; $('#confirm-close').disabled = true; $('#close-preview').replaceChildren();
    $('#close-error').textContent = '';
    try {
      const result = await previewCheckout(id,$('#purchase-date').value);
      if (current !== revision) return;
      preview = result;
    } catch (error) {
      if (current === revision) $('#close-error').textContent = error.message;
      return;
    }
    const box = $('#close-preview'); box.replaceChildren();
    if (preview.groups.some(group => group.limitUsage?.some(usage => usage.policy.limitBasis === 'spend'))) {
      box.append(el('p','muted','El saldo de consumo elegible se reparte proporcionalmente entre las líneas de este cierre. Si la promoción consume el saldo por orden de operaciones, cerrá cada operación en una lista separada.'));
    }
    for (const group of preview.groups) {
      box.append(el('h3','',group.storeName),el('p','',group.itemsSnapshot.length + ' producto(s) · ' + group.paymentName),
        el('strong','','Pago en caja · ' + pyg(group.checkoutPyg)),el('small','muted','Reintegro esperado · ' + pyg(group.expectedCashbackPyg)));
      for (const warning of new Set(group.itemsSnapshot.map(item => item.warning).filter(Boolean))) box.append(el('small','warning',warning));
    }
    box.append(el('p','',preview.pending ? preview.pending + ' producto(s) sin marcar quedarán fuera del comprobante.' : 'Todos los productos están marcados.'));
    $('#confirm-close').disabled = false;
  }
  listen($('#purchase-date'),'change',review);
  listen($('#close-list'),'click',async () => {
    await settle(); $('#purchase-date').value = businessDate(); dialog.showModal(); await review();
  });
  listen($('#cancel-close'),'click',() => dialog.close());
  listen($('#confirm-close'),'click',async e => {
    const button = e.currentTarget; button.disabled = true;
    try { await finishPurchase(id,preview); location.assign(historyUrl(id)); }
    catch (error) { $('#close-error').textContent = error.message; }
    finally { button.disabled = false; }
  });
}
