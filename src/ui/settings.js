import { modal } from './dialogs.js';
import { $,el,iconOnly,linkRow,listen,url } from './common.js';
import { budgetValue,saveBudget } from '../data/purchases.js';
import { exportBackup,inspectBackup,restoreBackup } from '../data/backup.js';
import { alertPreferences,saveAlerts } from '../data/preferences.js';
import { importer } from './import.js';

function download(backup,kind) {
  const blob = new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
  const href = URL.createObjectURL(blob), a = el('a');
  a.href = href; a.download = 'jogua-' + kind + '-' + backup.exportedAt.replace(/[:.]/g,'-') + '.json';
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(href),60000);
}
export async function settings() {
  const importSection = $('#file').closest('section');
  const importing = el('div','stack');
  importing.append($('#file').parentElement,importSection.querySelector('.text-link'),$('#preview'));
  const importButton = iconOnly(el('button'),'upload','Importar plantilla'); importButton.type = 'button'; importButton.id = 'open-import'; importSection.append(importButton);
  modal(importing,'Importar plantilla',{id:'import-dialog',trigger:importButton,host:importSection});
  const restoreSection = $('#restore-file').closest('section'), restoring = el('div','stack');
  restoring.append($('#restore-file').parentElement,$('#restore-preview'));
  const restoreButton = iconOnly(el('button','secondary'),'restore','Restaurar respaldo'); restoreButton.type = 'button'; restoreButton.id = 'open-restore'; restoreSection.append(restoreButton);
  const restoreModal = modal(restoring,'Restaurar respaldo',{id:'restore-dialog',trigger:restoreButton,host:restoreSection});
  importer();
  const links = $('#manage-links');
  for (const [path,glyph,title,desc] of [
    ['topes.html','wallet','Topes','Saldo por período, consumos externos y ajustes'],
    ['comparador.html','tag','Comparar compras','Comercios, medios y precios conocidos'],
    ['estadisticas.html','calendar','Estadísticas','Gasto, presupuesto y evolución de precios'],
    ['catalogo.html?tipo=products','basket','Productos','Cantidades habituales y categorías'],
    ['catalogo.html?tipo=categories','grid','Categorías','Organización de productos'],
    ['catalogo.html?tipo=stores','bag','Supermercados','Comercios de tus listas'],
    ['catalogo.html?tipo=paymentMethods','wallet','Medios de pago','Alias, tipo y banco'],
    ['historial.html','list','Historial','Compras cerradas y reintegros']
  ]) links.append(linkRow(url('pages/'+path),glyph,title,desc));
  $('#budget').value = (await budgetValue()) ?? '';
  listen($('#budget-form'),'submit',async e => { e.preventDefault(); await saveBudget($('#budget').value); $('#budget-status').textContent = 'Presupuesto guardado.'; });
  const alerts = await alertPreferences();
  for (const key of ['budgetPercent','capPercent']) $('#'+key).value = alerts[key] ?? '';
  listen($('#alerts-form'),'submit',async event => {
    event.preventDefault();
    await saveAlerts(Object.fromEntries(['budgetPercent','capPercent'].map(key => [key,$('#'+key).value.trim() === '' ? null : Number($('#'+key).value)])));
    $('#alerts-status').textContent = 'Avisos guardados.';
  });
  let selected,previous,revision = 0;
  listen($('#export'),'click',async () => { download(await exportBackup(),'respaldo'); });
  listen($('#restore-file'),'change',async e => {
    const current = ++revision;
    selected = previous = null; $('#restore-preview').hidden = true; $('#restore').disabled = true;
    const file = e.target.files[0]; if (!file) return;
    let backup;
    try { backup = JSON.parse((await file.text()).replace(/^\uFEFF/,'')); } catch { throw new Error('El archivo no contiene JSON válido.'); }
    const data = inspectBackup(backup);
    if (revision !== current) return;
    selected = backup;
    $('#restore-summary').textContent = 'Se reemplazarán todos los datos de este navegador por ' + data.shoppingLists.length + ' listas, ' + data.products.length + ' productos y ' + data.transactions.length + ' comprobantes. Copia del ' + new Date(backup.exportedAt).toLocaleString('es-PY') + '.';
    $('#restore-preview').hidden = false;
  });
  listen($('#pre-backup'),'click',async () => {
    const current = revision, copy = await exportBackup();
    if (current !== revision) return;
    download(copy,'antes-de-restaurar'); previous = copy; $('#restore').disabled = false;
  });
  listen($('#restore'),'click',async () => {
    if (!selected || !previous || !window.confirm('¿Confirmás el reemplazo completo de los datos de Joguá en este navegador?')) return;
    $('#restore').disabled = true;
    try {
      await restoreBackup(selected,previous);
      $('#restore-preview').hidden = true; $('#restore-file').value = ''; $('#budget').value = (await budgetValue()) ?? '';
      restoreModal.dialog.close(); $('#backup-status').textContent = 'Respaldo restaurado.';
    } finally { previous = null; }
  });
}
