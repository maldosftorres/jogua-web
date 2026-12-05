export const defaultAlerts = {budgetPercent:90,capPercent:90};
export function validateAlerts(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).length !== 2 || !['budgetPercent','capPercent'].every(key =>
      value[key] === null || Number.isInteger(value[key]) && value[key] >= 1 && value[key] <= 100)) throw new Error('Los avisos deben estar entre 1 y 100 %, o vacíos para desactivarlos.');
  return value;
}
