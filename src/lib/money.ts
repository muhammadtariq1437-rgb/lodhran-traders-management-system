import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Num = Decimal.Value | null | undefined;
export const D = (v: Num): Decimal => new Decimal(v === null || v === undefined || v === "" ? 0 : v);

/** Money is rounded half-up to 2 dp (paisa). */
export const round2 = (v: Num) => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Unit costs / rates keep 4 dp. */
export const round4 = (v: Num) => D(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
/** Quantities keep 3 dp. */
export const round3 = (v: Num) => D(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

export const m = (v: Num) => round2(v).toFixed(2);
export const q = (v: Num) => round3(v).toFixed(3);
export const r = (v: Num) => round4(v).toFixed(4);

export const sum = (vals: Num[]) => vals.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));

/**
 * Allocate `total` across `weights` proportionally so the parts sum exactly to `total` (largest remainder).
 * Used for invoice discount, tax and freight allocation to lines.
 */
export function allocate(total: Num, weights: Num[]): Decimal[] {
  const t = round2(total);
  const w = weights.map((x) => D(x));
  const wSum = sum(w);
  if (t.isZero() || w.length === 0) return w.map(() => new Decimal(0));
  if (wSum.isZero()) {
    const parts = w.map(() => new Decimal(0));
    parts[parts.length - 1] = t;
    return parts;
  }
  const raw = w.map((x) => t.mul(x).div(wSum));
  const floored = raw.map((x) => x.toDecimalPlaces(2, Decimal.ROUND_DOWN));
  let remainder = t.minus(sum(floored)).mul(100).toNumber();
  const order = raw
    .map((x, i) => ({ i, frac: x.minus(floored[i]).toNumber() }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; remainder > 0 && k < order.length; k++, remainder--) {
    floored[order[k].i] = floored[order[k].i].plus("0.01");
  }
  return floored;
}

const pkr = new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 3 });

export function formatMoney(v: Num, opts: { currency?: boolean; sign?: boolean } = {}) {
  const d = round2(v);
  const s = pkr.format(Math.abs(d.toNumber()));
  const neg = d.isNegative() && !d.isZero();
  const body = opts.currency === false ? s : `Rs ${s}`;
  return neg ? `-${body}` : opts.sign && d.gt(0) ? `+${body}` : body;
}
export const formatQty = (v: Num) => qtyFmt.format(round3(v).toNumber());

/** Describe a party balance in words: receivable / advance / payable. */
export function balanceLabel(v: Num, party: "customer" | "supplier") {
  const d = round2(v);
  if (d.isZero()) return "Fully paid";
  if (party === "customer") return d.gt(0) ? "To receive" : "Paid in advance";
  return d.gt(0) ? "To pay" : "Paid in advance";
}
