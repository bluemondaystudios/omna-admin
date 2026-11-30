import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useFunders, useSaveFunder } from '../../lib/api';
import { FUNDER_KINDS, funderKindLabel } from '../../lib/funding';
import { friendlyError } from '../../lib/supabase';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import type { Funder, FunderKind } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { EmptyState } from '../../ui/EmptyState';

const blank = (s: string) => (s.trim() === '' ? null : s.trim());

export function FunderForm({ funder, onDone }: { funder?: Funder; onDone: (f: Funder) => void }) {
  const online = useOnline();
  const save = useSaveFunder();
  const [v, setV] = useState({
    name: funder?.name ?? '', kind: (funder?.kind ?? 'medical_aid') as FunderKind, contact_person: funder?.contact_person ?? '', phone: funder?.phone ?? '',
    email: funder?.email ?? '', notes: funder?.notes ?? '', active: funder?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      e.stopPropagation();   // may sit inside another form: don't submit that one too
      if (!v.name.trim()) return setError('Enter the funder\'s name, e.g. “Discovery Health case management”.');
      if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return setError('That email address looks incomplete.');
      setError(null);
      let saved: Funder | undefined;
      const values = { name: v.name.trim(), kind: v.kind, contact_person: blank(v.contact_person), phone: blank(v.phone), email: blank(v.email), notes: blank(v.notes), active: v.active };
      if (await attempt(async () => (saved = await save.mutateAsync({ id: funder?.id, values })))) onDone(saved!);
    }}>
      <Field id="fu-name" label="Name"><input id="fu-name" className="input" autoComplete="off" value={v.name} onChange={set('name')} /></Field>
      <Field id="fu-kind" label="Kind">
        <select id="fu-kind" className="input" value={v.kind} onChange={set('kind')}>
          {FUNDER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
      </Field>
      <Field id="fu-contact" label="Contact person" optional hint="Usually the case manager"><input id="fu-contact" className="input" autoComplete="off" value={v.contact_person} onChange={set('contact_person')} /></Field>
      <div className="row-2">
        <Field id="fu-phone" label="Phone" optional><input id="fu-phone" className="input" type="tel" inputMode="tel" autoComplete="off" value={v.phone} onChange={set('phone')} /></Field>
        <Field id="fu-email" label="Email" optional><input id="fu-email" className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" value={v.email} onChange={set('email')} /></Field>
      </div>
      <Field id="fu-notes" label="Notes" optional hint="E.g. how they want reports sent, or their portal"><textarea id="fu-notes" className="input" rows={2} value={v.notes} onChange={set('notes')} /></Field>
      {funder ? <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => setV((x) => ({ ...x, active: e.target.checked }))} /> Still in use (untick to hide from the lists)</label> : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {/funders_name_key/.test(String(save.error?.message)) ? 'There is already a funder with that name.' : friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{funder ? 'Save changes' : 'Add funder'}</button>
    </form>
  );
}

/** A select of funders, with "+ New" to add one without leaving the form. */
export function FunderPicker({ id, value, onChange }: { id: string; value: string; onChange: (id: string) => void }) {
  const list = useFunders();
  const [adding, setAdding] = useState(false);
  const options = (list.data ?? []).filter((f) => f.active || f.id === value);
  return (
    <>
      <div className="input-with-btn">
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose a funder</option>
          {options.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>+ New</button>
      </div>
      {createPortal(
        <Sheet open={adding} onClose={() => setAdding(false)} title="New funder">
          {adding ? <FunderForm onDone={(f) => { onChange(f.id); setAdding(false); }} /> : null}
        </Sheet>,
        document.body,
      )}
    </>
  );
}

export function FundersPage() {
  const list = useFunders();
  const [sheet, setSheet] = useState<null | { funder?: Funder }>(null);
  const [showRetired, setShowRetired] = useState(false);
  const all = list.data ?? [];
  const shown = all.filter((f) => showRetired || f.active);
  const retired = all.filter((f) => !f.active).length;
  return (
    <div className="page">
      <PageHeader title="Funders" back="/more" sub="Medical aids, case managers and others who authorise therapy">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet({})}><Icon name="plus" size={20} /> Add</button>
      </PageHeader>
      {list.isError ? <p className="alert alert-error">{friendlyError(list.error)}</p> : null}
      {list.data && all.length === 0 ? (
        <EmptyState icon="shield" title="No funders yet">Add the medical aids and case managers who authorise therapy. Then record each patient's authorisations on their page, and the app counts the sessions used.</EmptyState>
      ) : null}
      {shown.length ? (
        <ul className="list card">
          {shown.map((f) => (
            <li key={f.id}>
              <button type="button" className="list-row" onClick={() => setSheet({ funder: f })}>
                <span className="list-icon"><Icon name="shield" /></span>
                <span className="list-main">
                  <strong className={f.active ? undefined : 'struck'}>{f.name}</strong>
                  <span className="muted small">{[funderKindLabel(f.kind), f.contact_person, f.email].filter(Boolean).join(' · ')}</span>
                </span>
                <Icon name="chevron" className="muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {retired ? <button type="button" className="btn btn-link" onClick={() => setShowRetired((x) => !x)}>{showRetired ? 'Hide' : 'Show'} funders no longer in use ({retired})</button> : null}
      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet?.funder ? 'Edit funder' : 'New funder'}>
        {sheet ? <FunderForm key={sheet.funder?.id ?? 'new'} funder={sheet.funder} onDone={() => setSheet(null)} /> : null}
      </Sheet>
    </div>
  );
}
