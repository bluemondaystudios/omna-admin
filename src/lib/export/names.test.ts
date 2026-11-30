import { describe, expect, it } from 'vitest';
import { financialYear } from '../dates';
import { backupName, packName, receiptFileName } from './names';

describe('export names', () => {
  it('names the pack, backup and receipts', () => {
    expect(packName(financialYear('2026-11-30'))).toBe('Omnacare-records-2026-27');
    expect(backupName('2026-11-30')).toBe('Omnacare-backup-2026-11-30');
    expect(receiptFileName({ id: 'abc', spent_on: '2026-11-26', category: 'medical_supplies', amount_cents: 115000 })).toBe('2026-11-26_medical_supplies_1150.00_abc.jpg');
  });
});
