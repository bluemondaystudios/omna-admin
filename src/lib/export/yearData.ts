// Fetching a tax year's records (light: no PDF or ZIP code), shared by the Reports screen and the exports.

import { requireSupabase } from '../supabase';
import type { FinancialYear } from '../dates';
import type { InvoiceWithDetails, PracticeSettings } from '../types';
import { fetchAll } from './fetchAll';
import type { PackExpense, YearData } from './pack';

export async function fetchSettings(): Promise<PracticeSettings> {
  const { data, error } = await requireSupabase().from('practice_settings').select('*').eq('id', 1).single();
  if (error) throw error;
  return data as PracticeSettings;
}

/** Issued and void invoices issued up to `until` (or all), with lines, payments and claims. */
export async function fetchInvoices(until?: string): Promise<InvoiceWithDetails[]> {
  const db = requireSupabase();
  return fetchAll<InvoiceWithDetails>((from, to) => {
    let q = db.from('invoices').select('*,invoice_lines(*),payments(*),claims(*)').neq('status', 'draft');
    if (until) q = q.lte('issue_date', until);
    return q.order('seq').range(from, to);
  });
}

export async function fetchYearData(fy: FinancialYear): Promise<YearData> {
  const db = requireSupabase();
  const [settings, invoices, expenses] = await Promise.all([
    fetchSettings(),
    fetchInvoices(fy.end),
    fetchAll<PackExpense>((from, to) =>
      db.from('expenses').select('*').is('deleted_at', null).gte('spent_on', fy.start).lte('spent_on', fy.end).order('spent_on').order('id').range(from, to),
    ),
  ]);
  return { fy, settings, invoices, expenses };
}
