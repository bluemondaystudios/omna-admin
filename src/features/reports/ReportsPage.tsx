import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSettings } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatZAR } from '../../lib/money';
import { financialYear, financialYearStarting, formatDate, todayISO } from '../../lib/dates';
import { categoryIcon, categoryLabel } from '../../lib/expenseCategories';
import { fetchYearData } from '../../lib/export/yearData';
import { computeYearReport } from '../../lib/export/yearReport';
import type { ExportOutcome } from '../../lib/export/run';
import type { ZipProgress } from '../../lib/export/zip';
import { useOnline } from '../../lib/useOnline';
import { PageHeader } from '../../ui/PageHeader';
import { Icon } from '../../ui/Icon';
import { ExportProgress, formatBytes } from '../../ui/ExportProgress';

export function ReportsPage() {
  const online = useOnline();
  const settings = useSettings();
  const startMonth = settings.data?.financial_year_start_month ?? 3;
  const current = financialYear(todayISO(), startMonth);
  const years = useMemo(() => Array.from({ length: 6 }, (_, i) => financialYearStarting(current.startYear - i, startMonth)), [current.startYear, startMonth]);
  const [startYear, setStartYear] = useState(current.startYear);
  const fy = years.find((y) => y.startYear === startYear) ?? current;

  const q = useQuery({ queryKey: ['year-report', fy.slug, startMonth], enabled: !!settings.data, queryFn: () => fetchYearData(fy) });
  const r = useMemo(() => (q.data ? computeYearReport(fy, q.data.invoices, q.data.expenses) : null), [q.data, fy]);
  const maxCat = Math.max(1, ...(r?.byCategory.map((c) => c.cents) ?? []));

  const [progress, setProgress] = useState<ZipProgress | null>(null);
  const [exporting, setExporting] = useState(false);
  const [outcome, setOutcome] = useState<ExportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportPack() {
    setExporting(true); setProgress(null); setOutcome(null); setError(null);
    try {
      const { runExportPack } = await import('../../lib/export/run');
      setOutcome(await runExportPack(fy, setProgress));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Reports" back="/more" />
      <label className="field">
        <span className="label">Tax year</span>
        <select className="input" aria-label="Tax year" value={startYear} onChange={(e) => { setStartYear(Number(e.target.value)); setOutcome(null); }}>
          {years.map((y) => <option key={y.startYear} value={y.startYear}>{y.description}</option>)}
        </select>
      </label>
      {q.isError ? <p className="alert alert-error">Couldn't load the figures. {friendlyError(q.error)}</p> : null}

      <div className="tiles" aria-busy={q.isPending}>
        <div className="tile card">
          <span className="tile-label">Money received</span>
          <span className="tile-value">{r ? formatZAR(r.receivedCents) : '—'}</span>
          {r ? <span className="tile-sub">{formatZAR(r.fromSchemesCents)} from medical aids</span> : null}
        </div>
        <div className="tile card tile-amber">
          <span className="tile-label">Expenses</span>
          <span className="tile-value">{r ? formatZAR(r.expensesCents) : '—'}</span>
          {r ? <span className="tile-sub">{r.expenseCount} expense{r.expenseCount === 1 ? '' : 's'}</span> : null}
        </div>
        <div className={`tile card${r && r.netCents < 0 ? ' tile-red' : ''}`}>
          <span className="tile-label">Received minus expenses</span>
          <span className="tile-value">{r ? formatZAR(r.netCents) : '—'}</span>
        </div>
        <div className="tile card">
          <span className="tile-label">Invoiced</span>
          <span className="tile-value">{r ? formatZAR(r.invoicedCents) : '—'}</span>
          {r ? <span className="tile-sub">{r.invoiceCount} invoice{r.invoiceCount === 1 ? '' : 's'}{r.voidCount ? `, ${r.voidCount} void` : ''}</span> : null}
        </div>
      </div>
      {r ? (
        <p className="muted small">
          Still owed at year end ({formatDate(fy.end)}): <strong>{formatZAR(r.outstandingAtYearEndCents)}</strong>.
          {r.outputVatCents > 0 ? <> VAT charged: <strong>{formatZAR(r.outputVatCents)}</strong>.</> : null}
          {r.inputVatCents > 0 ? <> VAT on expense slips: <strong>{formatZAR(r.inputVatCents)}</strong>.</> : null}
          {' '}Income is counted when it's received; your accountant decides which basis to use.
        </p>
      ) : null}

      <section className="section">
        <h2>Expenses by category</h2>
        {r && r.byCategory.length === 0 ? <p className="muted">No expenses in this tax year.</p> : null}
        {r && r.byCategory.length > 0 ? (
          <ul className="list card">
            {r.byCategory.map((c) => (
              <li key={c.category} className="list-row static bar-row">
                <span className="list-icon"><Icon name={categoryIcon(c.category)} /></span>
                <span className="list-main">
                  <strong>{categoryLabel(c.category)}</strong>
                  <span className="bar" aria-hidden="true"><span style={{ width: `${Math.max(2, (c.cents / maxCat) * 100)}%` }} /></span>
                </span>
                <span className="list-side"><span className="amount">{formatZAR(c.cents)}</span><span className="muted small">{c.count}×</span></span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="section card export-card">
        <h2>Export pack for SARS or your accountant</h2>
        <p className="muted">
          One ZIP file for {fy.label}: a summary, lists of invoices, payments, medical aid claims and expenses that open in Excel, every invoice as a PDF and every receipt photo.
          The invoice PDFs in the pack leave out diagnosis codes, because an accountant doesn't need them.
        </p>
        {exporting ? <ExportProgress progress={progress} preparing={!progress} /> : null}
        {outcome ? <p className="alert alert-info" role="status">Saved <strong>{outcome.fileName}</strong> ({formatBytes(outcome.sizeBytes)}) to your downloads. It names patients, so share it only with your accountant or SARS.</p> : null}
        {error ? <p className="alert alert-error">Couldn't make the export. {error}</p> : null}
        <button type="button" className="btn btn-primary btn-block" disabled={!online || exporting || !q.data} onClick={() => void exportPack()}>
          <Icon name="download" size={20} /> {exporting ? 'Exporting…' : `Export ${fy.label} pack`}
        </button>
      </section>
    </div>
  );
}
