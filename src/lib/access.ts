import { addDays } from "./dates";

export type Access = {
  /** full = normal use; warn = paid period ends within 7 days or in grace; readonly = view and download only */
  mode: "full" | "warn" | "readonly";
  message: string | null;
  paidUntil: string | null;
};

export function accessFor(sub: { status: string; paidUntil: string | null; graceDays: number } | null, today: string): Access {
  const contact = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "") ? ` Contact ${(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "")} to renew.` : " Contact your software provider to renew.";
  if (!sub) return { mode: "full", message: null, paidUntil: null };
  if (sub.status === "suspended") return { mode: "readonly", message: `This account is paused. You can still see and download everything, but you cannot add or change entries.${contact}`, paidUntil: sub.paidUntil };
  if (!sub.paidUntil) return { mode: "full", message: null, paidUntil: null };
  const lastDay = addDays(sub.paidUntil, sub.graceDays);
  if (today > lastDay) return { mode: "readonly", message: `Your subscription ended on ${sub.paidUntil}. You can still see and download everything, but you cannot add or change entries.${contact}`, paidUntil: sub.paidUntil };
  if (today > sub.paidUntil) return { mode: "warn", message: `Your subscription ended on ${sub.paidUntil}. Please renew by ${lastDay} to keep adding entries.${contact}`, paidUntil: sub.paidUntil };
  if (addDays(today, 7) >= sub.paidUntil) return { mode: "warn", message: `Your subscription is paid until ${sub.paidUntil}. Please renew soon.${contact}`, paidUntil: sub.paidUntil };
  return { mode: "full", message: null, paidUntil: sub.paidUntil };
}
