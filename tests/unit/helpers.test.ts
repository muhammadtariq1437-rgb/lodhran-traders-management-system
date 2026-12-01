import { describe, expect, it } from "vitest";
import { resolvePeriod, addMonths, todayPK } from "@/lib/dates";
import { waNumber } from "@/lib/whatsapp";
import { computeSale } from "@/lib/invoice-math";
import { formatMoney, balanceLabel } from "@/lib/money";
import { settingsSchema } from "@/lib/settings-schema";

describe("dates", () => {
  it("resolves named periods in Asia/Karachi", () => {
    expect(resolvePeriod("month", undefined, undefined, "2026-11-30")).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolvePeriod("last_month", undefined, undefined, "2026-03-15")).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(resolvePeriod("3m", undefined, undefined, "2026-11-30")).toMatchObject({ from: "2026-08-31", to: "2026-11-30" });
    expect(resolvePeriod("custom", "2026-05-10", "2026-05-01").from).toBe("2026-05-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(todayPK(new Date("2026-11-29T20:30:00Z"))).toBe("2026-11-30"); // UTC+5
  });
});
describe("whatsapp", () => {
  it("normalises Pakistani numbers", () => {
    expect(waNumber("0304-4294952")).toBe("923044294952");
    expect(waNumber("+92 340 8883009")).toBe("923408883009");
    expect(waNumber("12")).toBeNull();
  });
});
describe("invoice math", () => {
  it("applies line and invoice discounts then tax", () => {
    const c = computeSale({ lines: [{ quantity: 3, rate: 100, discount: 30 }, { quantity: 1, rate: 50, discount: 0 }], invoiceDiscount: 20, taxPercent: 5, paid: 100, previousBalance: 0 });
    expect(c.subtotal.toFixed(2)).toBe("320.00");
    expect(c.tax.toFixed(2)).toBe("15.00");
    expect(c.total.toFixed(2)).toBe("315.00");
    expect(c.invoiceBalance.toFixed(2)).toBe("215.00");
    expect(() => computeSale({ lines: [{ quantity: 1, rate: 10, discount: 11 }], invoiceDiscount: 0, taxPercent: 0, paid: 0, previousBalance: 0 })).toThrow();
  });
});
describe("formatting & settings", () => {
  it("formats PKR and balance labels", () => {
    expect(formatMoney(-1234.5)).toBe("-Rs 1,234.50");
    expect(balanceLabel(-5, "customer")).toBe("Paid in advance");
    expect(balanceLabel(5, "supplier")).toBe("To pay");
  });
  it("defaults keep tax disabled and the address empty", () => {
    const s = settingsSchema.parse({});
    expect(s.tax.enabled).toBe(false);
    expect(s.tax.defaultRatePercent).toBe(0);
    expect(s.business.address).toBe("");
    expect(s.business.phones).toEqual(["0304-4294952", "0340-8883009"]);
  });
});
