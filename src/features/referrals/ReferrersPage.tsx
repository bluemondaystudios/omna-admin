import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useReferrers, useSaveReferrer } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import type { Referrer } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { EmptyState } from '../../ui/EmptyState';

const blank = (s: string) => (s.trim() === '' ? null : s.trim());

/** "Dr A.H. Narotam · GP, Vitastar Medical Centre" */
export function referrerLabel(r: Pick<Referrer, 'name' | 'profession' | 'practice'>): string {
  const rest = [r.profession, r.practice].filter(Boolean).join(', ');
  return rest ? `${r.name} · ${rest}` : r.name;
}

export function ReferrerForm({ referrer, onDone }: { referrer?: Referrer; onDone: (r: Referrer) => void }) {
  const online = useOnline();
  const save = useSaveReferrer();
  const [v, setV] = useState({
    name: referrer?.name ?? '', profession: referrer?.profession ?? '', practice: referrer?.practice ?? '', practice_no: referrer?.practice_no ?? '',
    phone: referrer?.phone ?? '', email: referrer?.email ?? '', address: referrer?.address ?? '', active: referrer?.active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      e.stopPropagation();   // may sit inside another form (patient, plan): don't submit that one too
      if (!v.name.trim()) return setError('Enter the name, e.g. “Dr A.H. Narotam”.');
      if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) return setError('That email address looks incomplete.');
      setError(null);
      let saved: Referrer | undefined;
      const values = { name: v.name.trim(), profession: blank(v.profession), practice: blank(v.practice), practice_no: blank(v.practice_no), phone: blank(v.phone), email: blank(v.email), address: blank(v.address), active: v.active };
      if (await attempt(async () => (saved = await save.mutateAsync({ id: referrer?.id, values })))) onDone(saved!);
    }}>
      <Field id="rf-name" label="Name"><input id="rf-name" className="input" autoComplete="off" value={v.name} onChange={set('name')} /></Field>
      <div className="row-2">
        <Field id="rf-prof" label="Profession" optional>
          <input id="rf-prof" className="input" list="rf-professions" autoComplete="off" value={v.profession} onChange={set('profession')} />
          <datalist id="rf-professions">{['GP', 'Orthopaedic surgeon', 'Neurologist', 'Sports physician', 'Biokineticist', 'Chiropractor', 'Specialist physician'].map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field id="rf-pno" label="Practice no." optional><input id="rf-pno" className="input" inputMode="numeric" autoComplete="off" value={v.practice_no} onChange={set('practice_no')} /></Field>
      </div>
      <Field id="rf-practice" label="Practice" optional><input id="rf-practice" className="input" autoComplete="off" value={v.practice} onChange={set('practice')} /></Field>
      <div className="row-2">
        <Field id="rf-phone" label="Phone" optional><input id="rf-phone" className="input" type="tel" inputMode="tel" autoComplete="off" value={v.phone} onChange={set('phone')} /></Field>
        <Field id="rf-email" label="Email" optional><input id="rf-email" className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" value={v.email} onChange={set('email')} /></Field>
      </div>
      <Field id="rf-address" label="Address" optional><textarea id="rf-address" className="input" rows={2} value={v.address} onChange={set('address')} /></Field>
      {referrer ? (
        <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => setV((x) => ({ ...x, active: e.target.checked }))} /> Still referring (untick to hide from the lists)</label>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || save.isPending}>{referrer ? 'Save changes' : 'Add practitioner'}</button>
    </form>
  );
}

/** A select of referring practitioners, with "+ New" to add one without leaving the form. */
export function ReferrerPicker({ id, value, onChange }: { id: string; value: string; onChange: (id: string) => void }) {
  const list = useReferrers();
  const [adding, setAdding] = useState(false);
  const options = (list.data ?? []).filter((r) => r.active || r.id === value);
  return (
    <>
      <div className="input-with-btn">
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not referred / unknown</option>
          {options.map((r) => <option key={r.id} value={r.id}>{referrerLabel(r)}</option>)}
        </select>
        <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>+ New</button>
      </div>
      {createPortal(
        <Sheet open={adding} onClose={() => setAdding(false)} title="New referring practitioner">
          {adding ? <ReferrerForm onDone={(r) => { onChange(r.id); setAdding(false); }} /> : null}
        </Sheet>,
        document.body,
      )}
    </>
  );
}

export function ReferrersPage() {
  const list = useReferrers();
  const [sheet, setSheet] = useState<null | { referrer?: Referrer }>(null);
  const [showRetired, setShowRetired] = useState(false);
  const all = list.data ?? [];
  const shown = all.filter((r) => showRetired || r.active);
  const retired = all.filter((r) => !r.active).length;
  return (
    <div className="page">
      <PageHeader title="Referring practitioners" back="/more" sub="Doctors and others who send patients">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet({})}><Icon name="plus" size={20} /> Add</button>
      </PageHeader>
      {list.isError ? <p className="alert alert-error">{friendlyError(list.error)}</p> : null}
      {list.data && all.length === 0 ? (
        <EmptyState icon="users" title="No referring practitioners yet">Add the doctors who send patients, e.g. a GP, a hospital doctor or a case manager. You can then record who referred each patient, and address report letters to them.</EmptyState>
      ) : null}
      {shown.length ? (
        <ul className="list card">
          {shown.map((r) => (
            <li key={r.id}>
              <button type="button" className="list-row" onClick={() => setSheet({ referrer: r })}>
                <span className="list-icon"><Icon name="person" /></span>
                <span className="list-main">
                  <strong className={r.active ? undefined : 'struck'}>{r.name}</strong>
                  <span className="muted small">{[r.profession, r.practice, r.phone].filter(Boolean).join(' · ') || ' '}</span>
                </span>
                <Icon name="chevron" className="muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {retired ? <button type="button" className="btn btn-link" onClick={() => setShowRetired((v) => !v)}>{showRetired ? 'Hide' : 'Show'} practitioners no longer referring ({retired})</button> : null}
      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet?.referrer ? 'Edit practitioner' : 'New referring practitioner'}>
        {sheet ? <ReferrerForm key={sheet.referrer?.id ?? 'new'} referrer={sheet.referrer} onDone={() => setSheet(null)} /> : null}
      </Sheet>
    </div>
  );
}
