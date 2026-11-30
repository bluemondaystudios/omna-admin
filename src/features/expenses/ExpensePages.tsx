import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useExpense, useExpenses, useReceiptUrl, useSaveExpense, useSoftDeleteExpense } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatZAR } from '../../lib/money';
import { formatDate, formatMonth } from '../../lib/dates';
import { EXPENSE_CATEGORIES, categoryIcon, categoryLabel } from '../../lib/expenseCategories';
import { groupByMonth } from '../../lib/grouping';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import type { Expense } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';
import { ExpenseForm } from './ExpenseForm';

export function ExpensesPage() {
  const location = useLocation();
  const q = useExpenses();
  const [category, setCategory] = useState('');
  const saved = (location.state as { saved?: boolean } | null)?.saved;
  const all = q.data ?? [];
  const groups = groupByMonth(all.filter((x) => !category || x.category === category).map((x) => ({ ...x, amount_cents: Number(x.amount_cents) })));

  return (
    <div className="page">
      <PageHeader title="Expenses" back="/more">
        <Link to="/expenses/new" className="btn btn-primary btn-sm"><Icon name="camera" size={20} /> Log</Link>
      </PageHeader>
      {saved ? <p className="alert alert-info" role="status">Expense saved.</p> : null}
      {all.length > 0 ? (
        <select className="input" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {EXPENSE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      ) : null}
      {q.isError ? <p className="alert alert-error">Couldn't load expenses. {friendlyError(q.error)}</p> : null}
      {q.data && all.length === 0 ? (
        <EmptyState icon="receipt" title="No expenses yet">
          <p>Snap the slip whenever the practice pays for supplies, rent, equipment or services. Every expense lowers the tax bill.</p>
          <Link to="/expenses/new" className="btn btn-primary">Log expense</Link>
        </EmptyState>
      ) : null}
      {groups.map((g) => (
        <section key={g.month} className="section">
          <div className="section-head"><h2>{formatMonth(g.month)}</h2><span className="amount">{formatZAR(g.totalCents)}</span></div>
          <ul className="list card">
            {g.items.map((x: Expense) => (
              <li key={x.id}>
                <Link to={`/expenses/${x.id}`} className="list-row">
                  <span className="list-icon"><Icon name={categoryIcon(x.category)} /></span>
                  <span className="list-main">
                    <strong>{x.supplier ?? categoryLabel(x.category)}</strong>
                    <span className="muted small">{[formatDate(x.spent_on), x.supplier ? categoryLabel(x.category) : null, x.receipt_path ? null : 'No receipt photo'].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="amount">{formatZAR(Number(x.amount_cents))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {all.length > 0 && groups.length === 0 ? <p className="muted center">No expenses in this category.</p> : null}
    </div>
  );
}

export function LogExpensePage() {
  const navigate = useNavigate();
  const online = useOnline();
  const save = useSaveExpense();
  return (
    <div className="page">
      <PageHeader title="Log expense" back="/expenses" />
      <ExpenseForm submitLabel="Save expense" canSave={online} confirmWithoutPhoto onSubmit={async (values, photo) => {
        await save.mutateAsync({ values, photo });
        navigate('/expenses', { replace: true, state: { saved: true } });
      }} />
    </div>
  );
}

export function ExpenseDetail() {
  const { id } = useParams();
  const q = useExpense(id);
  if (q.isError) return <p className="alert alert-error">Couldn't load this expense. {friendlyError(q.error)}</p>;
  if (!q.data) return <div className="page" aria-busy="true" />;
  if (q.data.deleted_at) return <p className="alert alert-info">This expense was deleted. It's kept in your records but no longer counted.</p>;
  return <EditExpense key={q.data.id} expense={q.data} />;
}

function EditExpense({ expense }: { expense: Expense }) {
  const navigate = useNavigate();
  const online = useOnline();
  const save = useSaveExpense();
  const del = useSoftDeleteExpense();
  const url = useReceiptUrl(expense.receipt_path);
  const [saved, setSaved] = useState(false);
  return (
    <div className="page">
      <PageHeader title={expense.supplier ?? categoryLabel(expense.category)} back="/expenses" sub={`${formatDate(expense.spent_on)} · ${formatZAR(Number(expense.amount_cents))}`} />
      {saved ? <p className="alert alert-info" role="status">Changes saved.</p> : null}
      <ExpenseForm
        initial={{ ...expense, amount_cents: Number(expense.amount_cents), vat_cents: Number(expense.vat_cents) }}
        existingReceiptUrl={url.data ?? null}
        submitLabel="Save changes"
        canSave={online}
        onSubmit={async (values, photo) => {
          await save.mutateAsync({ id: expense.id, values, photo, existingPath: expense.receipt_path });
          setSaved(true);
        }}
      >
        <button type="button" className="btn btn-link btn-danger-text" disabled={!online || del.isPending} onClick={async () => {
          if (!window.confirm("Delete this expense? It stops counting in your totals, but it's kept in your records (and its receipt photo is kept).")) return;
          if (await attempt(() => del.mutateAsync(expense.id))) navigate('/expenses', { replace: true });
        }}>Delete expense</button>
        {del.isError ? <p className="alert alert-error">{friendlyError(del.error)}</p> : null}
      </ExpenseForm>
    </div>
  );
}
