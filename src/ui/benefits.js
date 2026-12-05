export const typeNames = { unverified:'Por confirmar', direct:'Descuento en caja', cashback:'Reintegro posterior' };
export function benefitLabel(rule) {
  if (rule.calculation === 'fixed') return 'Gs. '+rule.fixedPyg.toLocaleString('es-PY')+' por operación';
  if (rule.calculation === 'multibuy') return rule.buyQty+'×'+rule.payQty;
  return (rule.rateBps/100).toLocaleString('es-PY')+' %';
}
