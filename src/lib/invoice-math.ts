import { AppError } from "./errors";
import { allocate, D, round2, sum } from "./money";

/**
 * Pure invoice math (shared with the POS preview):
 *  line gross = qty × rate; line net = gross − line discount; subtotal = Σ line net;
 *  total = subtotal − invoice discount + tax; invoice balance = total − payment;
 *  grand balance = previous balance + total − payment.
 * Tax is computed on (subtotal − invoice discount) and rounded half-up to the paisa; no other rounding is applied.
 */
export function computeSale(input: { lines: { quantity: number; rate: number; discount: number }[]; invoiceDiscount: number; taxPercent: number; paid: number; previousBalance: number | string }) {
  const lines = input.lines.map((l) => {
    const gross = round2(D(l.quantity).mul(l.rate));
    const discount = round2(l.discount);
    if (discount.gt(gross)) throw new AppError("Line discount cannot exceed the line amount.");
    return { gross, discount, net: gross.minus(discount) };
  });
  const subtotal = sum(lines.map((l) => l.net));
  const grossTotal = sum(lines.map((l) => l.gross));
  const invoiceDiscount = round2(input.invoiceDiscount);
  if (invoiceDiscount.gt(subtotal)) throw new AppError("Invoice discount cannot exceed the subtotal.");
  const taxable = subtotal.minus(invoiceDiscount);
  const tax = round2(taxable.mul(input.taxPercent).div(100));
  const total = taxable.plus(tax);
  const paid = round2(input.paid);
  const discAlloc = allocate(invoiceDiscount, lines.map((l) => l.net));
  const taxAlloc = allocate(tax, lines.map((l, i) => l.net.minus(discAlloc[i])));
  return {
    lines: lines.map((l, i) => ({ ...l, allocatedInvoiceDiscount: discAlloc[i], tax: taxAlloc[i] })),
    grossTotal, subtotal, lineDiscountTotal: sum(lines.map((l) => l.discount)), invoiceDiscount, tax, total, paid,
    invoiceBalance: total.minus(paid), previousBalance: round2(input.previousBalance), grandBalance: round2(input.previousBalance).plus(total).minus(paid),
  };
}

