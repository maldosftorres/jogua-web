import { formModal,modal } from './dialogs.js';
import { iconOnly,$,el,listen } from './common.js';
import { options } from './catalog.js';
import { limitsData,externalUsage,releaseUsage } from '../data/limits.js';
import { businessDate,validDate } from '../domain/purchase.js';
import { limitKey,usedLimit,periodNames } from '../domain/limits.js';
import { alertPreferences } from '../data/preferences.js';
import { pyg } from '../domain/pricing.js';

export async function limitsPage() {
  const adding = formModal($('#usage-form'),'Registrar consumo externo','usage');
  const alerts = await alertPreferences();
  let data = await limitsData();
  const ruleSelect = $('#limit-rule'), payment = $('#limit-payment'), date = $('#limit-date');
  options(ruleSelect,data.rules.filter(row => row.limitPyg != null),null);
  options(payment,data.payments,'Sin especificar'); date.value = businessDate();
  function render() {
    const rule = data.rules.find(row => row.id === ruleSelect.value), box = $('#limit-balance'), entries = $('#limit-entries');
    box.replaceChildren(); entries.replaceChildren(); $('#usage-submit').disabled = adding.trigger.disabled = !rule;
    if (!rule) { box.append(el('p','muted','Configurá un tope por período en Descuentos para empezar.')); return; }
    if (!validDate(date.value)) throw new Error('Elegí una fecha válida.');
    const key = limitKey(rule,payment.value || null,date.value), used = usedLimit(data.ledger,key);
    const basis = rule.limitBasis === 'spend' ? 'consumo elegible' : 'beneficio';
    $('#usage-label').textContent = 'Consumo externo de '+basis+' (Gs.)';
    box.append(el('h2','',rule.limitGroup || rule.name),el('p','muted',periodNames[rule.limitPeriod]+' · Tope de '+basis+' · '+(rule.limitScope || 'Separado por medio de pago')));
    for (const [name,value] of [['Tope',rule.limitPyg],['Consumido / reservado',used],['Disponible estimado',Math.max(0,rule.limitPyg-used)]]) {
      const row = el('p','total-row'); row.append(el('span','',name),el('strong','',pyg(value))); box.append(row);
    }
    if (alerts.capPercent != null && used > 0 && used < rule.limitPyg && used >= rule.limitPyg*alerts.capPercent/100) box.append(el('p','warning','Ya consumiste al menos el '+alerts.capPercent+' % del tope.'));
    if (used >= rule.limitPyg) box.append(el('p','warning','El tope está agotado para este período y medio.'));
    if (rule.limitPeriod === 'campaign' && (date.value < rule.validFrom || date.value > rule.validTo)) box.append(el('p','warning','La fecha seleccionada está fuera de la campaña.'));
    const rows = data.ledger.filter(row => row.key === key).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
    if (!rows.length) entries.append(el('p','muted','Sin movimientos en este período.'));
    for (const row of rows) {
      const article = el('article','receipt');
      article.append(el('h3','',row.kind === 'reservation' ? 'Compra confirmada' : row.kind === 'external' ? 'Consumo externo' : 'Liberación de consumo'),
        el('p','',row.date+' · '+pyg(row.amountPyg)),el('p','muted',row.note));
      const remaining = row.amountPyg+data.ledger.filter(r => r.parentId === row.id).reduce((sum,r) => sum+r.amountPyg,0);
      if (row.kind !== 'adjustment' && remaining > 0) {
        const trigger = iconOnly(el('button','secondary'),'plus','Registrar liberación / corrección'); trigger.type = 'button'; article.append(trigger);
        const form = el('form','stack');
        const amountLabel = el('label','','Importe a liberar (Gs., máximo '+pyg(remaining)+')'), amount = el('input'); amount.inputMode = 'numeric'; amount.required = true; amountLabel.append(amount);
        const noteLabel = el('label','','Motivo'), note = el('input'); note.required = true; note.maxLength = 500; noteLabel.append(note);
        const allowedLabel = el('label','inline-check','Confirmo que las condiciones permiten liberar este consumo'), allowed = el('input'); allowed.type = 'checkbox'; allowed.required = true; allowedLabel.prepend(allowed);
        const button = iconOnly(el('button','','Guardar ajuste'),'save'); form.append(amountLabel,noteLabel,allowedLabel,button); const adjustment = modal(form,'Registrar liberación / corrección',{trigger,host:article});
        listen(form,'submit',async e => { e.preventDefault(); button.disabled = true;
          try { await releaseUsage(row.id,amount.value,note.value,allowed.checked); data = await limitsData(); adjustment.dialog.close(); render(); adding.trigger.focus(); $('#limit-status').textContent = 'Ajuste registrado.'; }
          finally { button.disabled = false; }
        });
      }
      entries.append(article);
    }
  }
  listen(ruleSelect,'change',() => { const rule = data.rules.find(r => r.id === ruleSelect.value); payment.value = rule?.paymentMethodIds?.[0] ?? ''; render(); });
  listen(payment,'change',render); listen(date,'change',render);
  listen($('#usage-form'),'submit',async e => {
    e.preventDefault(); $('#usage-submit').disabled = true;
    try { await externalUsage(ruleSelect.value,payment.value || null,date.value,$('#usage-amount').value,$('#usage-note').value); data = await limitsData(); $('#usage-form').reset(); adding.dialog.close(); render(); $('#limit-status').textContent = 'Consumo externo registrado.'; }
    finally { $('#usage-submit').disabled = false; }
  });
  payment.value = data.rules.find(row => row.id === ruleSelect.value)?.paymentMethodIds?.[0] ?? '';
  render();
}
