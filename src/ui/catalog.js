import { catalogs,saveRecord,setActive,catalogRecord } from '../data/catalog.js';
import { $,el,icon,iconOnly,listen,url } from './common.js';
import { typeNames,benefitLabel } from './benefits.js';
import { productPrices,historyData } from '../data/purchases.js';
import { businessDate,quote,amountFromUnit } from '../domain/purchase.js';
import { pyg } from '../domain/pricing.js';
import { usualQuantity } from '../domain/template.js';
import { calculationNames,periodNames } from '../domain/limits.js';
import { limitsData } from '../data/limits.js';
import { quantityInput,formatMoneyInput } from './inputs.js';
import { modal } from './dialogs.js';

const titles = { products:'Productos',categories:'Categorías',stores:'Supermercados',paymentMethods:'Medios de pago',promotions:'Promociones' };
const singular = { products:'producto',categories:'categoría',stores:'supermercado',paymentMethods:'medio de pago',promotions:'regla' };
const glyphs = {products:'basket',categories:'grid',stores:'bag',paymentMethods:'wallet',promotions:'tag'};
export function options(select, rows, empty, value = '') {
  select.replaceChildren();
  if (empty !== null) select.append(new Option(empty,''));
  for (const row of rows) select.append(new Option(row.name,row.id));
  select.value = value ?? '';
  if (empty === null && !value && rows.length) select.value = rows[0].id;
}
function button(title,fn) {
  const btn = el('button','secondary',title);
  const glyphs = {Editar:'edit',Duplicar:'copy',Archivar:'archive',Recuperar:'restore',Activa:'pause',Inactiva:'play'};
  iconOnly(btn,glyphs[title]);
  btn.type = 'button';
  listen(btn,'click',fn);
  return btn;
}
export async function catalogPage(table = new URL(location.href).searchParams.get('tipo') || 'products') {
  if (!Object.hasOwn(titles,table)) throw new Error('Catálogo desconocido.');
  let data = await catalogs(), editing = null;
  const promo = table === 'promotions';
  const box = $('#records'), form = $('#record-form'), fields = $('#record-fields');
  const editorSection = form.parentElement, heading = $('#editor-heading');
  const add = iconOnly(el('button'),'plus','Agregar '+singular[table]); add.type = 'button'; add.id = 'open-record';
  $('#records-heading').parentElement.append(add);
  const status = $('#record-status'); $('#records').before(status);
  const editor = modal(form,'Agregar '+singular[table],{id:'record-dialog',host:editorSection.parentElement});
  heading.remove(); editorSection.remove(); editor.heading.id = 'editor-heading'; editor.dialog.setAttribute('aria-labelledby','editor-heading');
  add.addEventListener('click',() => edit({},true));
  $('#records-heading').textContent = promo ? 'Mis promociones' : titles[table];
  if (promo) {
    const {receipts} = await historyData(businessDate().slice(0,7));
    $('#monthly-saving').textContent = receipts.length ? pyg(receipts.reduce((sum,r) => sum+r.directDiscountPyg+r.receivedCashbackPyg,0)) : 'Sin compras cerradas';
  }
  if (!promo) {
    $('h1').textContent = titles[table]; document.title = titles[table] + ' · Joguá';
    for (const [name,title] of Object.entries(titles).filter(([key]) => key !== 'promotions')) {
      const a = el('a','chip',title); a.href = url('pages/catalogo.html?tipo=' + name);
      a.addEventListener('focus',() => a.scrollIntoView({block:'nearest',inline:'nearest'}));
      if (name === table) a.setAttribute('aria-current','page');
      $('#catalog-tabs').append(a);
    }
  }
  function render() {
    const term = $('#record-search').value.trim().toLocaleLowerCase('es-PY');
    const rows = data[table].filter(row => ($('#inactive').checked || row.active) && row.name.toLocaleLowerCase('es-PY').includes(term))
      .sort((a,b) => a.name.localeCompare(b.name,'es'));
    box.replaceChildren(); $('#count').textContent = String(rows.length);
    for (const row of rows) {
      const card = el('article','catalog-row'), tile = el('span','icon-tile'); tile.append(icon(glyphs[table]));
      const copy = el('div','row-copy'); copy.append(el('strong','',row.name));
      const find = (key,id) => data[key].find(r => r.id === id)?.name;
      let details = '';
      if (promo) details = [benefitLabel(row),typeNames[row.type],row.verificationStatus !== 'user_verified' && 'Condiciones sin verificar',find('stores',row.storeIds?.[0]),
        find('paymentMethods',row.paymentMethodIds?.[0]),row.weekdays?.length && row.weekdays.map(v => ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][v]).join(', '),row.validTo && 'Hasta ' + row.validTo,row.capPyg != null && 'Tope por operación ' + pyg(row.capPyg),row.limitPyg != null && periodNames[row.limitPeriod]+' · '+pyg(row.limitPyg)+' de '+(row.limitBasis === 'spend' ? 'consumo elegible' : 'beneficio'),row.limitGroup && 'Grupo: '+row.limitGroup].filter(Boolean).join(' · ');
      if (table === 'products') details = [find('categories',row.categoryId),usualQuantity(row),find('stores',row.preferredStoreId)].filter(Boolean).join(' · ');
      if (table === 'paymentMethods') details = [row.type,row.bankName].filter(Boolean).join(' · ');
      copy.append(el('small','muted',[details,!row.active && (row.archived ? 'Archivado' : 'Inactivo')].filter(Boolean).join(' · ')));
      const actions = el('div','row-buttons');
      actions.append(button('Editar',() => edit(row)));
      if (table === 'products') {
        const prices = el('details','price-history');
        prices.append(el('summary','','Últimos precios'));
        const detail = el('div');
        prices.append(detail);
        listen(prices,'toggle',async () => {
          if (!prices.open || detail.childElementCount) return;
          const entries = await productPrices(row.id);
          if (!entries.length) detail.append(el('small','muted','Sin compras registradas.'));
          for (const entry of entries) detail.append(el('small','muted',[
            entry.purchaseDate,find('stores',entry.storeId),entry.quantity != null ? [entry.quantity,entry.unit].filter(v => v != null).join(' ') : '',
            'Importe de línea ' + pyg(entry.grossPyg)
          ].filter(Boolean).join(' · ')));
        });
        copy.append(prices);
      }
      if (promo) {
        actions.append(button('Duplicar',() => edit({...row,id:null,name:(row.name.slice(0,110) + ' (copia)')})));
        const toggle = button(row.active ? 'Activa' : 'Inactiva',async () => { await setActive(table,row.id,!row.active); await refresh(); });
        toggle.setAttribute('role','switch'); toggle.setAttribute('aria-checked',String(row.active));
        toggle.setAttribute('aria-label','Activar ' + row.name); actions.append(toggle);
      }
      if (!row.archived) actions.append(button('Archivar',async () => {
        if (window.confirm('¿Archivar «' + row.name + '»? Podés recuperarlo en los registros inactivos.')) {
          await setActive(table,row.id,false,true); await refresh();
        }
      }));
      else actions.append(button('Recuperar',async () => { await setActive(table,row.id,true); await refresh(); }));
      card.append(tile,copy,actions); box.append(card);
    }
    if (!rows.length) box.append(el('p','muted',term ? 'Sin coincidencias.' : 'Todavía no hay registros para esta vista.'));
  }
  async function refresh() { data = await catalogs(); render(); edit({},false); }
  function field(title,key,value,choices,type = 'text') {
    const wrap = el('label','',title), control = el(choices ? 'select' : 'input');
    control.name = key;
    if (choices) { for (const [id,name] of choices) control.append(new Option(name,id)); }
    else { control.type = type; control.maxLength = 120; }
    control.value = value ?? ''; wrap.append(control); fields.append(wrap); return control;
  }
  function edit(row = {}, scroll = true) {
    editing = row.id || null; fields.replaceChildren();
    if (promo) $('#simulation-result').textContent = '';
    $('#editor-heading').textContent = (editing ? 'Editar ' : 'Agregar ') + singular[table];
    field('Nombre','name',row.name).required = true;
    const choose = (title,key,target,value,empty) => field(title,key,value,[['',empty],...data[target].filter(r => r.active || r.id === value).map(r => [r.id,r.name])]);
    if (table === 'products') {
      choose('Categoría','categoryId','categories',row.categoryId,'Sin categoría');
      choose('Comercio habitual','preferredStoreId','stores',row.preferredStoreId,'Sin preferencia');
      quantityInput(field('Cantidad habitual','qtyText',usualQuantity(row)));
    }
    if (table === 'paymentMethods') {
      field('Tipo','type',row.type?.toUpperCase() || 'EFECTIVO',['EFECTIVO','DÉBITO','CRÉDITO','TRANSFERENCIA','OTRO'].map(v => [v,v]));
      field('Banco (opcional)','bankName',row.bankName);
    }
    if (promo) {
      choose('Comercio','storeId','stores',row.storeIds?.[0],'Todos los comercios');
      choose('Categoría','categoryId','categories',row.categoryId,'Todas las categorías');
      choose('Medio de pago','paymentMethodId','paymentMethods',row.paymentMethodIds?.[0],'Cualquier medio');
      field('Tipo de beneficio','type',row.type || 'direct',Object.entries(typeNames));
      const mode = field('Cálculo','calculation',row.calculation || 'percent',Object.entries(calculationNames));
      const rate = field('Porcentaje','percent',row.rateBps == null ? '' : row.rateBps/100); rate.inputMode = 'decimal';
      const fixed = field('Beneficio fijo por operación (Gs.)','fixedPyg',row.fixedPyg); fixed.inputMode = 'numeric';
      const buy = field('Unidades llevadas','buyQty',row.buyQty ?? 2,null,'number');
      const pay = field('Unidades pagadas','payQty',row.payQty ?? 1,null,'number');
      const modeFields = () => {
        rate.required = mode.value === 'percent'; rate.parentElement.hidden = mode.value !== 'percent';
        fixed.parentElement.hidden = mode.value !== 'fixed';
        buy.parentElement.hidden = pay.parentElement.hidden = mode.value !== 'multibuy';
      };
      listen(mode,'change',modeFields); modeFields();
      field('Compra mínima elegible (Gs.)','minimumPyg',row.minimumPyg).inputMode = 'numeric';
      field('Desde','validFrom',row.validFrom,null,'date'); field('Hasta','validTo',row.validTo,null,'date');
      field('Tope de beneficio por operación (Gs.)','capPyg',row.capPyg).inputMode = 'numeric';
      field('Tope por período (Gs., vacío: sin tope)','limitPyg',row.limitPyg).inputMode = 'numeric';
      field('Período del tope','limitPeriod',row.limitPeriod || 'month',Object.entries(periodNames));
      field('Qué limita el tope','limitBasis',row.limitBasis || 'benefit',[['benefit','Beneficio'],['spend','Consumo elegible (porcentaje)']]);
      field('Grupo compartido (opcional)','limitGroup',row.limitGroup);
      field('Cuenta compartida (vacío: por medio de pago)','limitScope',row.limitScope);
      for (const [title,key] of [['Solo estos productos (vacío: todos)','productIds'],['Productos excluidos','excludedProductIds']]) {
        const control = field(title,key,'',data.products.map(p => [p.id,p.name]));
        control.multiple = true; control.size = 4;
        for (const option of control.options) option.selected = row[key]?.includes(option.value) ?? false;
      }
      field('Grupo de acumulación (opcional)','stackingGroup',row.stackingGroup);
      field('Base del reintegro acumulado','cashbackBase',row.cashbackBase || 'checkout',[['checkout','Después del descuento en caja'],['gross','Bruto original']]);
      field('Notas y condiciones','notes',row.notes).maxLength = 500;
      fields.append(el('p','muted','Para acumular un descuento y un reintegro, verificá ambas reglas, asignales el mismo grupo de acumulación y seleccioná ambas en la lista. El grupo de acumulación es independiente del grupo de topes. Un grupo comparte el tope; cambiar su importe actualiza todas sus reglas. Sin cuenta compartida, el saldo se separa por medio de pago. Los consumos de otros sitios se registran en Topes.'));
      const days = el('fieldset','days'); days.append(el('legend','','Días aplicables (vacío: todos)'));
      ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].forEach((day,index) => {
        const label = el('label','chip',day), check = el('input'); check.type = 'checkbox'; check.name = 'day'; check.value = index;
        check.checked = row.weekdays?.includes(index) ?? false; label.prepend(check); days.append(label);
      }); fields.append(days);
      const verified = el('label','inline-check','Verifiqué las condiciones del beneficio');
      const check = el('input'); check.type = 'checkbox'; check.name = 'verified'; check.checked = row.verificationStatus === 'user_verified';
      verified.prepend(check); fields.append(verified);
    }
    $('#cancel-edit').hidden = false;
    if (scroll) { editor.open(); form.elements.name.focus(); }
  }
  function values() {
    const formData = new FormData(form);
    return {...Object.fromEntries(formData),active:editing ? data[table].find(r => r.id === editing).active : true,weekdays:formData.getAll('day').map(Number),productIds:formData.getAll('productIds'),excludedProductIds:formData.getAll('excludedProductIds')};
  }
  if (promo) {
    quantityInput($('#simulation-quantity'));
    listen($('#simulate'),'click',async () => {
      const rule = {...catalogRecord(table,values()),id:editing || 'preview'};
      const item = {id:'line',grossPyg:$('#simulation-amount').value,promotionId:rule.id,categoryId:rule.categoryId,
        storeId:rule.storeIds[0],paymentMethodId:rule.paymentMethodIds[0]};
      item.productId = rule.productIds[0];
      if (rule.calculation === 'multibuy') {
        const invalid = $('#simulation-quantity').closest('fieldset').querySelector(':invalid');
        if (invalid) { invalid.reportValidity(); throw new Error('Corregí la cantidad antes de simular.'); }
        item.qtyText = $('#simulation-quantity').value;
        item.pricingMode = 'unit'; item.unitPricePyg = $('#simulation-unit').value;
        item.grossPyg = amountFromUnit(item.qtyText,item.unitPricePyg);
        if (item.grossPyg === null) throw new Error('Ingresá el precio unitario.');
        $('#simulation-amount').value = item.grossPyg;
        formatMoneyInput($('#simulation-amount'));
      }
      if (item.grossPyg === '') throw new Error('Ingresá el importe para simular.');
      const result = quote([item],new Map([[rule.id,rule]]),$('#simulation-date').value,(await limitsData()).ledger);
      $('#simulation-result').textContent = [result.lines[0].warning,'Caja: ' + pyg(result.total.checkout) + ' · Reintegro: ' + pyg(result.total.cashback) + ' · Costo estimado: ' + pyg(result.total.effective)].filter(Boolean).join(' · ');
    });
    $('#simulation-date').value = businessDate();
  }
  listen(form,'submit',async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]'); submit.disabled = true;
    try { await saveRecord(table,editing,values()); await refresh(); editor.dialog.close(); add.focus(); $('#record-status').textContent = 'Guardado en este dispositivo.'; }
    finally { submit.disabled = false; }
  });
  listen($('#record-search'),'input',render); listen($('#inactive'),'change',render); $('#cancel-edit').addEventListener('click',editor.dismiss);
  render(); edit({},false);
}
