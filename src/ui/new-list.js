import { createList } from '../data/shopping.js';
import { $, el, listUrl, listen } from './common.js';

export function setupNewList(templates) {
  const form = $('#new-form');
  const dialog = $('#new-dialog');
  for (const template of templates) {
    const option = el('option','',template.name);
    option.value = template.id;
    form.elements.template.append(option);
  }
  form.elements.template.addEventListener('change', () => {
    if (!form.elements.name.value) form.elements.name.value = templates.find(t => t.id === form.elements.template.value)?.name ?? '';
  });
  listen($('#new'),'click', () => { $('#form-error').textContent = ''; dialog.showModal(); form.elements.name.focus(); });
  listen($('#cancel'),'click', () => dialog.close());
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button:not([type])');
    submit.disabled = true;
    try { location.assign(listUrl(await createList(form.elements.name.value, form.elements.template.value || null))); }
    catch (error) { $('#form-error').textContent = error.message; submit.disabled = false; }
  });
}
