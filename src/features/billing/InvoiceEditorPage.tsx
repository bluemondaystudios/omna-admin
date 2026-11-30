import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  invoiceCodeProblems, useBillingItems, useDeleteDraft, useEncounters, useInvoice, useIssueInvoice, useMemberships,
  usePatient, usePatientSearch, useSaveDraft, useSchemes, useSettings, visitBillingCodes,
} from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, formatDateTime, todayISO } from '../../lib/dates';
import { formatZAR, parseZAR, centsToDecimal } from '../../lib/money';
import { formatRate, invoiceTotalsFromLines, lineAmountCents, parseQuantity } from '../../lib/invoiceMath';
import { attempt } from '../../lib/attempt';
import { patientName } from '../../lib/patientDisplay';
import { useOnline } from '../../lib/useOnline';
import type { BillTo, InvoiceWithDetails, Patient } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { MoneyInput } from '../../ui/MoneyInput';
import { Icd10Picker } from '../../ui/Icd10Picker';
import { Icon } from '../../ui/Icon';
import { isCurrent } from '../patients/MedicalAidSection';
import { KIND_LABELS } from '../clinical/VisitsSection';

interface LineState {
  key: string;
  description: string;
  tariff_code: string;
  nappi_code: string;
  icd10_codes: string[];
  service_date: string;
  quantity: string;
  price: string;
}

let keySeq = 0;
const newKey = () => `l${++keySeq}`;
const blankLine = (date: string, codes: string[] = []): LineState => ({
  key: newKey(), description: '', tariff_code: '', nappi_code: '', icd10_codes: codes, service_date: date, quantity: '1', price: '',
});

function PatientChooser({ onPick }: { onPick: (p: Patient) => void }) {
  const [text, setText] = useState('');
  const q = usePatientSearch(text, { limit: 8 });
  return (
    <div className="form">
      <Field id="inv-patient" label="Patient">
        <input id="inv-patient" className="input" type="search" autoFocus placeholder="Name, file no., ID or phone" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {q.data && q.data.length > 0 ? (
        <ul className="list card">
          {q.data.map((p) => (
            <li key={p.id}>
              <button type="button" className="list-row" onClick={() => onPick(p)}>
                <span className="list-main"><strong>{patientName(p)}</strong><span className="muted small">{[p.file_no, p.phone].filter(Boolean).join(' · ')}</span></span>
                <Icon name="chevron" className="muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {q.data && q.data.length === 0 ? <p className="muted">No patients match. <Link to="/patients/new">Register a new patient</Link> first.</p> : null}
    </div>
  );
}

function Editor({ patient, draft, visitFromLink }: { patient: Patient; draft?: InvoiceWithDetails; visitFromLink: string | null }) {
  const navigate = useNavigate();
  const online = useOnline();
  const settings = useSettings();
  const items = useBillingItems();
  const memberships = useMemberships(patient.id);
  const schemes = useSchemes();
  const visits = useEncounters(patient.id);
  const save = useSaveDraft();
  const issue = useIssueInvoice();
  const del = useDeleteDraft();
  const today = todayISO();

  const current = (memberships.data ?? []).filter((m) => isCurrent(m, today));
  const [billTo, setBillTo] = useState<BillTo>(draft?.bill_to ?? 'patient');
  const [membershipId, setMembershipId] = useState<string>(draft?.membership_id ?? '');
  const [visitId, setVisitId] = useState<string>(draft?.encounter_id ?? visitFromLink ?? '');
  const [notes, setNotes] = useState(draft?.notes ?? '');
  const [lines, setLines] = useState<LineState[]>(() =>
    draft && draft.invoice_lines.length > 0
      ? draft.invoice_lines.map((l) => ({
          key: newKey(), description: l.description, tariff_code: l.tariff_code ?? '', nappi_code: l.nappi_code ?? '', icd10_codes: l.icd10_codes,
          service_date: l.service_date ?? '', quantity: String(Number(l.quantity)), price: centsToDecimal(Number(l.unit_price_cents)).replace('.', ','),
        }))
      : [blankLine(today)],
  );
  const [visitCodes, setVisitCodes] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Once saved, further saves update the same draft (a new invoice must not be saved twice)
  const [savedId, setSavedId] = useState<string | undefined>(draft?.id);

  // Default: medical aid when the patient has one (new invoices only)
  useEffect(() => {
    if (draft || !memberships.data) return;
    if (current.length > 0) {
      setBillTo('medical_aid');
      setMembershipId((m) => m || current[0]!.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberships.data]);

  // The visit's ICD-10 codes (from signed notes), offered for lines without codes
  useEffect(() => {
    if (!visitId) { setVisitCodes([]); return; }
    let live = true;
    visitBillingCodes(visitId).then((c) => {
      if (!live) return;
      setVisitCodes(c);
      if (c.length > 0) setLines((ls) => ls.map((l) => (l.icd10_codes.length === 0 ? { ...l, icd10_codes: c } : l)));
    }).catch(() => undefined);
    const v = visits.data?.find((x) => x.id === visitId);
    if (v && !draft) setLines((ls) => ls.map((l) => (l.service_date === today ? { ...l, service_date: v.seen_at.slice(0, 10) } : l)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitId, visits.data]);

  const vatBp = settings.data?.vat_registered ? settings.data.vat_rate_bp : 0;
  const parsed = lines.map((l) => {
    const q = parseQuantity(l.quantity);
    const p = l.price.trim() === '' ? null : parseZAR(l.price);
    return { q, p, amount: q !== null && p !== null ? lineAmountCents(q, p) : 0 };
  });
  const totals = invoiceTotalsFromLines(parsed.map((x) => x.amount), vatBp);
  const schemeName = (id: string) => schemes.data?.find((s) => s.id === id)?.name ?? 'Medical aid';
  const setLine = (key: string, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const activeItems = useMemo(() => (items.data ?? []).filter((i) => i.active), [items.data]);

  function validate(): string | null {
    const used = lines.filter((l, i) => l.description.trim() || l.price.trim() || parsed[i]!.p !== null);
    if (used.length === 0) return 'Add at least one line.';
    for (const [i, l] of lines.entries()) {
      if (!l.description.trim() && !l.price.trim()) continue;
      if (!l.description.trim()) return `Line ${i + 1} needs a description.`;
      if (parsed[i]!.q === null) return `Line ${i + 1}: enter a quantity above 0, e.g. 1.`;
      if (parsed[i]!.p === null) return `Line ${i + 1}: enter a price, e.g. 520,00.`;
    }
    if (billTo === 'medical_aid' && !membershipId) return 'Choose the medical aid, or bill the patient.';
    return null;
  }

  async function saveDraft(): Promise<string | null> {
    const problem = validate();
    if (problem) { setError(problem); return null; }
    setError(null);
    let id: string | null = null;
    await attempt(async () => {
      id = await save.mutateAsync({
        id: savedId, patient_id: patient.id, encounter_id: visitId || null, bill_to: billTo,
        membership_id: billTo === 'medical_aid' ? membershipId || null : null, notes: notes.trim() || null,
        lines: lines.filter((l) => l.description.trim()).map((l, i) => ({
          position: i + 1, description: l.description.trim(), tariff_code: l.tariff_code.trim() || null, nappi_code: l.nappi_code.trim() || null,
          icd10_codes: l.icd10_codes, service_date: l.service_date || null, quantity: parsed[lines.indexOf(l)]!.q!, unit_price_cents: parsed[lines.indexOf(l)]!.p!,
        })),
      });
    });
    if (id) setSavedId(id);
    return id;
  }

  async function onIssue() {
    setBusy(true);
    setProblems([]);
    try {
      const id = await saveDraft();
      if (!id) return;
      const found = billTo === 'medical_aid' ? await invoiceCodeProblems(id) : [];
      if (found.length > 0) {
        setProblems(found);
        return;
      }
      if (!window.confirm(`Issue this invoice for ${formatZAR(totals.total)}? It gets the next number and can't be edited after this.`)) return;
      if (await attempt(() => issue.mutateAsync({ id }))) navigate(`/billing/${id}`, { replace: true });
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form has-action-bar" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const id = await saveDraft();
      if (id) navigate(`/billing/${id}`, { replace: true });
    }}>
      <div className="card list-row static">
        <span className="list-icon"><Icon name="person" /></span>
        <span className="list-main"><strong>{patientName(patient)}</strong><span className="muted small">{[patient.file_no, patient.phone].filter(Boolean).join(' · ')}</span></span>
      </div>

      <fieldset className="fieldset card">
        <legend>Who pays</legend>
        <div className="segmented" role="radiogroup" aria-label="Who pays" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <button type="button" role="radio" aria-checked={billTo === 'patient'} className={`seg${billTo === 'patient' ? ' is-active' : ''}`} onClick={() => setBillTo('patient')}>Patient (cash)</button>
          <button type="button" role="radio" aria-checked={billTo === 'medical_aid'} disabled={current.length === 0} className={`seg${billTo === 'medical_aid' ? ' is-active' : ''}`} onClick={() => { setBillTo('medical_aid'); setMembershipId((m) => m || current[0]?.id || ''); }}>Medical aid</button>
        </div>
        {current.length === 0 ? <p className="muted small">No current medical aid on file. Add one on the patient's page to bill a scheme.</p> : null}
        {billTo === 'medical_aid' && current.length > 0 ? (
          <Field id="inv-membership" label="Medical aid">
            <select id="inv-membership" className="input" value={membershipId} onChange={(e) => setMembershipId(e.target.value)}>
              {current.map((m) => <option key={m.id} value={m.id}>{schemeName(m.scheme_id)} · {m.member_no}{m.dependant_code ? ` (${m.dependant_code})` : ''}</option>)}
            </select>
          </Field>
        ) : null}
        {billTo === 'medical_aid' && !settings.data?.practice_no ? <p className="alert alert-warn">Medical aids need the practice number. An admin can add it in Settings.</p> : null}
        <Field id="inv-visit" label="Visit" optional hint={visitCodes.length > 0 ? `ICD-10 codes from this visit's notes: ${visitCodes.join(', ')}` : undefined}>
          <select id="inv-visit" className="input" value={visitId} onChange={(e) => setVisitId(e.target.value)}>
            <option value="">Not linked to a visit</option>
            {(visits.data ?? []).map((v) => <option key={v.id} value={v.id}>{formatDateTime(v.seen_at)} · {KIND_LABELS[v.kind]}{v.reason ? ` · ${v.reason}` : ''}</option>)}
          </select>
        </Field>
      </fieldset>

      {lines.map((l, i) => (
        <fieldset key={l.key} className="line-card card">
          <div className="line-head">
            <strong>Line {i + 1}</strong>
            {lines.length > 1 ? <button type="button" className="btn-link btn-danger-text" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>Remove</button> : null}
          </div>
          {activeItems.length > 0 ? (
            <Field id={`li-item-${l.key}`} label="From the price list" optional>
              <select id={`li-item-${l.key}`} className="input" value="" onChange={(e) => {
                const it = activeItems.find((x) => x.id === e.target.value);
                if (it) setLine(l.key, { description: it.description, tariff_code: it.tariff_code ?? '', nappi_code: it.nappi_code ?? '', price: centsToDecimal(Number(it.unit_price_cents)).replace('.', ',') });
              }}>
                <option value="">Choose an item…</option>
                {activeItems.map((it) => <option key={it.id} value={it.id}>{[it.tariff_code, it.description].filter(Boolean).join(' · ')} · {formatZAR(Number(it.unit_price_cents))}</option>)}
              </select>
            </Field>
          ) : null}
          <Field id={`li-desc-${l.key}`} label="Description">
            <input id={`li-desc-${l.key}`} className="input" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} placeholder="e.g. GP consultation" />
          </Field>
          <div className="row-2">
            <Field id={`li-tariff-${l.key}`} label="Tariff code" optional><input id={`li-tariff-${l.key}`} className="input" value={l.tariff_code} onChange={(e) => setLine(l.key, { tariff_code: e.target.value })} placeholder="e.g. 0190" /></Field>
            <Field id={`li-date-${l.key}`} label="Date of service" optional><input id={`li-date-${l.key}`} className="input" type="date" value={l.service_date} onChange={(e) => setLine(l.key, { service_date: e.target.value })} /></Field>
          </div>
          <Field id={`li-icd-${l.key}`} label="ICD-10 codes" optional={billTo !== 'medical_aid'} hint={billTo === 'medical_aid' ? 'Required by medical aids. Main diagnosis first.' : undefined}>
            <Icd10Picker id={`li-icd-${l.key}`} value={l.icd10_codes} onChange={(c) => setLine(l.key, { icd10_codes: c })} />
          </Field>
          <div className="row-2">
            <Field id={`li-qty-${l.key}`} label="Quantity"><input id={`li-qty-${l.key}`} className="input" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></Field>
            <Field id={`li-price-${l.key}`} label={vatBp ? 'Unit price (excl. VAT)' : 'Unit price'}><MoneyInput id={`li-price-${l.key}`} value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} /></Field>
          </div>
          <details>
            <summary className="small muted">Medicine or consumable (NAPPI code)</summary>
            <Field id={`li-nappi-${l.key}`} label="NAPPI code" optional><input id={`li-nappi-${l.key}`} className="input" inputMode="numeric" value={l.nappi_code} onChange={(e) => setLine(l.key, { nappi_code: e.target.value })} /></Field>
          </details>
          <div className="line-amount"><span className="muted">Amount</span><strong className="amount">{formatZAR(parsed[i]!.amount)}</strong></div>
        </fieldset>
      ))}
      <button type="button" className="btn btn-secondary" onClick={() => setLines((ls) => [...ls, blankLine(ls.at(-1)?.service_date || today, visitCodes)])}>
        <Icon name="plus" /> Add line
      </button>

      <Field id="inv-notes" label="Notes on the invoice" optional>
        <textarea id="inv-notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      <div className="card totals-card">
        {vatBp ? (
          <>
            <div className="total-row small"><span className="muted">Subtotal (excl. VAT)</span><span className="amount">{formatZAR(totals.subtotal)}</span></div>
            <div className="total-row small"><span className="muted">VAT ({formatRate(vatBp)})</span><span className="amount">{formatZAR(totals.vat)}</span></div>
          </>
        ) : null}
        <div className="total-row"><span>{vatBp ? 'Total (incl. VAT)' : 'Total'}</span><span className="amount">{formatZAR(totals.total)}</span></div>
        <p className="muted small">{vatBp ? 'Issued as a TAX INVOICE with your VAT number.' : 'Issued as an INVOICE (not VAT-registered).'}</p>
      </div>

      {problems.length > 0 ? (
        <div className="alert alert-error" role="alert">
          <strong>Fix these ICD-10 codes before issuing:</strong>
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      ) : null}
      {error ? <p className="alert alert-error" role="alert">{error}</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      {issue.isError ? <p className="alert alert-error" role="alert">Couldn't issue. {friendlyError(issue.error)}</p> : null}

      {savedId ? (
        <button type="button" className="btn btn-link btn-danger-text" disabled={del.isPending} onClick={async () => {
          if (!window.confirm('Delete this draft? It has no number yet, so nothing is lost from your records.')) return;
          if (await attempt(() => del.mutateAsync(savedId))) navigate('/billing', { replace: true });
        }}>Delete draft</button>
      ) : null}

      <ActionBar>
        <button type="submit" className="btn btn-secondary grow" disabled={!online || busy || save.isPending}>Save draft</button>
        <button type="button" className="btn btn-primary grow" disabled={!online || busy || save.isPending} onClick={() => void onIssue()}>
          {busy ? 'Issuing…' : 'Issue invoice'}
        </button>
      </ActionBar>
    </form>
  );
}

export function InvoiceEditorPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const draft = useInvoice(id);
  const patientId = draft.data?.patient_id ?? params.get('patient') ?? undefined;
  const patient = usePatient(patientId);

  if (id && draft.isError) return <p className="alert alert-error">Couldn't load this invoice. {friendlyError(draft.error)}</p>;
  if (id && draft.data && draft.data.status !== 'draft') return <Navigate to={`/billing/${id}`} replace />;
  if (id && !draft.data) return <div className="page" aria-busy="true" />;

  return (
    <div className="page">
      <PageHeader title={id ? 'Draft invoice' : 'New invoice'} back={id ? '/billing' : patientId ? `/patients/${patientId}` : '/billing'}
        sub={draft.data ? `Started ${formatDate(draft.data.created_at.slice(0, 10))}` : undefined} />
      {!patientId ? (
        <PatientChooser onPick={(p) => setParams({ patient: p.id }, { replace: true })} />
      ) : patient.data ? (
        <Editor key={patient.data.id + (draft.data?.id ?? 'new')} patient={patient.data} draft={draft.data} visitFromLink={params.get('visit')} />
      ) : patient.isError ? (
        <p className="alert alert-error">{friendlyError(patient.error)}</p>
      ) : (
        <div aria-busy="true" />
      )}
    </div>
  );
}
