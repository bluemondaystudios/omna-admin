import { centsToDecimal } from '../money';
import type { FinancialYear } from '../dates';

/** "Omnacare-records-2026-27" (folder inside the ZIP, and the ZIP's name without .zip). */
export function packName(fy: FinancialYear): string {
  return `Omnacare-records-${fy.slug}`;
}

/** "Omnacare-backup-2026-11-30" */
export function backupName(todayIso: string): string {
  return `Omnacare-backup-${todayIso}`;
}

/** receipts/2026-11-26_medical_supplies_1150.00_<expense-id>.jpg */
export function receiptFileName(e: { id: string; spent_on: string; category: string; amount_cents: number }): string {
  return `${e.spent_on}_${e.category}_${centsToDecimal(Number(e.amount_cents))}_${e.id}.jpg`;
}
