import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXPENSE_CATEGORIES, categoryLabel } from './expenseCategories';

describe('expense categories', () => {
  it('match the database enum exactly', () => {
    const sql = readFileSync('supabase/migrations/0001_init.sql', 'utf8');
    const m = /create type public\.expense_category as enum \(([\s\S]*?)\);/.exec(sql);
    const inDb = [...m![1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
    expect(EXPENSE_CATEGORIES.map((c) => c.value).sort()).toEqual(inDb);
  });
  it('have friendly labels', () => {
    expect(categoryLabel('waste_disposal')).toBe('Medical waste');
  });
});
