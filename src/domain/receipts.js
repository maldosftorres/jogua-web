export function refundTotal(receipt) {
  return (receipt.refunds ?? []).reduce((sum,row) => sum+row.amountPyg,0);
}
export function expectedCashback(receipt) {
  return receipt.expectedCashbackPyg-(receipt.refunds ?? []).reduce((sum,row) => sum+(row.cancelledCashbackPyg ?? 0),0);
}
export function confirmedCost(receipt) {
  return receipt.checkoutPyg-receipt.receivedCashbackPyg-refundTotal(receipt);
}
