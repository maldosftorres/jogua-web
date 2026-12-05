import { parseTemplate, quantityWarning, keyOf, validateReview } from '../domain/template.js';
import { fingerprint, importTemplate } from '../data/import-template.js';
import { $, el, listen, listUrl } from './common.js';
import { typeNames } from './benefits.js';
import { quantityInput } from './inputs.js';

export function importer() {
  let preview, hash, selection = 0;
  function summary() {
    const included = preview.lines.filter(line => line.included);
    const counts = preview.stores.map(store => store.name + ' · ' + included.filter(line => keyOf(line.store) === keyOf(store.name)).length);
    $('#preview-summary').textContent = included.length + ' productos incluidos. ' + counts.join(' / ');
  }
  function show() {
    $('#preview-name').textContent = preview.name;
    const shops = $('#shop-review'), lines = $('#line-review');
    shops.replaceChildren(); lines.replaceChildren();
    for (const shop of preview.stores) {
      if (shop.rateBps === null) { shops.append(el('p','muted',shop.name + ' · Sin tasa')); continue; }
      const wrap = el('label','review-shop',shop.name + ' · ' + (shop.rateBps/100).toLocaleString('es-PY') + ' %');
      const select = el('select');
      for (const [value,name] of Object.entries(typeNames)) {
        const option = el('option','',name); option.value = value; select.append(option);
      }
      select.value = shop.type;
      select.addEventListener('change',() => { shop.type = select.value; });
      wrap.append(select); shops.append(wrap);
    }
    for (const line of preview.lines) {
      const row = el('div','review-line'), toggle = el('label','check'), include = el('input');
      include.type = 'checkbox'; include.checked = true; include.setAttribute('aria-label','Incluir ' + line.name);
      toggle.append(include);
      const copy = el('div','row-copy'), warning = el('small','warning',quantityWarning(line.qtyText));
      copy.append(el('strong','',line.name),el('small','muted',line.store + ' · ' + line.category),warning);
      const field = el('label','','Cantidad'), input = el('input'); input.maxLength = 80; input.value = line.qtyText;
      input.setAttribute('aria-label','Cantidad de ' + line.name);
      field.append(input);
      input.addEventListener('input',() => { line.qtyText = input.value; warning.textContent = quantityWarning(line.qtyText); });
      include.addEventListener('change',() => { line.included = include.checked; input.disabled = !line.included; summary(); });
      row.append(toggle,copy,field); lines.append(row);
      quantityInput(input);
    }
    summary(); $('#preview').hidden = false;
  }
  listen($('#file'),'change',async event => {
    const current = ++selection;
    $('#preview').hidden = true; preview = null;
    const file = event.target.files[0]; if (!file) return;
    if (file.size > 2_000_000) throw new Error('El archivo supera los 2 MB.');
    let data;
    try { data = JSON.parse((await file.text()).replace(/^\uFEFF/,'')); } catch { throw new Error('El archivo no contiene JSON válido.'); }
    const parsed = parseTemplate(data), signature = await fingerprint(parsed);
    if (selection !== current) return;
    preview = parsed; hash = signature; show();
  });
  listen($('#confirm'),'click',async () => {
    const invalid = $('#line-review').querySelector(':invalid');
    if (invalid) { invalid.reportValidity(); throw new Error('Corregí las cantidades antes de importar.'); }
    validateReview(preview);
    $('#confirm').disabled = true; $('#file').disabled = true;
    try {
      const id = await importTemplate(preview,hash);
      // La concesión de almacenamiento persistente depende del navegador.
      try { await navigator.storage?.persist?.(); } catch { /* El borrador ya está guardado. */ }
      location.assign(listUrl(id));
    }
    finally { $('#confirm').disabled = false; $('#file').disabled = false; }
  });
}
