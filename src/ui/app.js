import { $, icon, initShell, report } from './common.js';
import { setupOffline } from './updates.js';
import { home } from './home.js';
import { shopping } from './list.js';
import { catalogPage } from './catalog.js';
import { historyPage } from './history.js';
import { settings } from './settings.js';
import { limitsPage } from './limits.js';
import { comparePage } from './compare.js';
import { analyticsPage } from './analytics.js';
import { initializeCatalog } from '../data/defaults.js';
import { formatMoneyInputs } from './inputs.js';

initShell();
for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon));
setupOffline();
const pages = { home, list:shopping, benefits:() => catalogPage('promotions'), catalog:catalogPage, history:historyPage, more:settings,limits:limitsPage,compare:comparePage,analytics:analyticsPage };
$('main').inert = true; $('main').setAttribute('aria-busy','true');
try { await initializeCatalog(); await pages[document.body.dataset.page](); formatMoneyInputs(); }
catch (error) {
  report(error);
  if ($('#recent')) $('#recent').textContent = 'No se pudieron leer las listas.';
  if ($('#records')) $('#records').textContent = 'No se pudieron leer los registros.';
}

finally { $('main').inert = false; $('main').setAttribute('aria-busy','false'); document.body.dataset.ready = 'true'; }
