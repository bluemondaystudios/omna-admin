import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  useDeleteClaim, useDeletePayment, useInvoice, useMemberships, useRecordPayment, useSaveClaim, useSaveDraft, useSchemes, useVoidInvoice,
} from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import { centsToDecimal, formatZAR, parseZAR } from '../../lib/money';
import { formatQuantity, formatRate } from '../../lib/invoiceMath';
import { displayStatus } from '../../lib/invoiceStatus';
import { CLAIM_STATUS_LABEL, CLAIM_STATUS_TONE, METHOD_LABEL, accountSplit, claimPaidCents, invoiceFileName, invoiceShareText } from '../../lib/billing';
import { invoicePdfFile, isTaxInvoice } from '../../lib/pdf/invoicePdf';
import { downloadFile, shareOrDownload } from '../../lib/sharePdf';
import { whatsAppLink } from '../../lib/whatsapp';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import type { Claim, ClaimStatus, InvoiceWithDetails, Payer, PaymentMethod } from '../../lib/types';
import { PageHeader } from '../../ui/PageHeader';
import { StatusPill } from '../../ui/StatusPill';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { MoneyInput } from '../../ui/MoneyInput';
import { Icon } from '../../ui/Icon';
import { isCurrent } from '../patients/MedicalAidSection';
import logoUrl from '../../assets/logo.png';

async function logoDataUrl(): Promise<string | undefined> {
  try {
    const blob = await (await fetch(logoUrl)).blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = () => resolve(undefined);
      r.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

function PaymentForm({ invoice, defaults, onDone }: { invoice: InvoiceWithDetails; defaults: { payer: Payer; claimId?: string; amountCents: number }; onDone: () => void }) {
  const online = useOnline();
  const record = useRecordPayment();
  const [payer, setPayer] = useState<Payer>(defaults.payer);
  const [claimId, setClaimId] = useState(defaults.claimId ?? invoice.claims[0]?.id ?? '');
  const [amount, setAmount] = useState(defaults.amountCents > 0 ? centsToDecimal(defaults.amountCents).replace('.', ',') : '');
  const [paidOn, setPaidOn] = useState(todayISO());
  const [method, setMethod] = useState<PaymentMethod>(defaults.payer === 'medical_aid' ? 'eft' : 'card');
  const [reference, setReference] = useState('');
  const cents = parseZAR(amount);
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!cents || cents <= 0) return;
      const ok = await attempt(() => record.mutateAsync({
        invoice_id: invoice.id, payer, claim_id: payer === 'medical_aid' ? claimId || null : null, paid_on: paidOn, amount_cents: cents,
        method, reference: reference.trim() || null, notes: null,
      }));
      if (ok) onDone();
    }}>
      {invoice.bill_to === 'medical_aid' ? (
        <div className="segmented" role="radiogroup" aria-label="Paid by" style={{ gridTemplateColumns: '1fr 1fr' }}>
          {(['medical_aid', 'patient'] as Payer[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={payer === p} className={`seg${payer === p ? ' is-active' : ''}`} onClick={() => { setPayer(p); setMethod(p === 'medical_aid' ? 'eft' : 'card'); }}>
              {p === 'medical_aid' ? 'Medical aid' : 'Patient'}
            </button>
          ))}
        </div>
      ) : null}
      {payer === 'medical_aid' && invoice.claims.length > 0 ? (
        <Field id="pay-claim" label="For claim">
          <select id="pay-claim" className="input" value={claimId} onChange={(e) => setClaimId(e.target.value)}>
            {invoice.claims.map((c) => <option key={c.id} value={c.id}>Submitted {formatDate(c.submitted_on)}{c.scheme_reference ? ` · ${c.scheme_reference}` : ''}</option>)}
          </select>
        </Field>
      ) : null}
      <Field id="pay-amount" label="Amount received" error={amount && !cents ? 'Enter an amount, e.g. 450,00' : undefined}>
        <MoneyInput id="pay-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <div className="row-2">
        <Field id="pay-date" label="Date paid"><input id="pay-date" className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
        <Field id="pay-method" label="How">
          <select id="pay-method" className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
        </Field>
      </div>
      <Field id="pay-ref" label="Reference" optional hint={payer === 'medical_aid' ? 'e.g. the remittance number' : undefined}>
        <input id="pay-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      {record.isError ? <p className="alert alert-error" role="alert">{friendlyError(record.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || !cents || record.isPending}>
        {record.isPending ? 'Saving…' : `Record ${cents ? formatZAR(cents) : 'payment'}`}
      </button>
    </form>
  );
}

function ClaimForm({ invoice, claim, onDone }: { invoice: InvoiceWithDetails; claim?: Claim; onDone: () => void }) {
  const online = useOnline();
  const save = useSaveClaim();
  const del = useDeleteClaim();
  const memberships = useMemberships(invoice.patient_id);
  const [submittedOn, setSubmittedOn] = useState(claim?.submitted_on ?? todayISO());
  const [amount, setAmount] = useState(centsToDecimal(Number(claim?.claimed_cents ?? invoice.total_cents)).replace('.', ','));
  const [status, setStatus] = useState<ClaimStatus>(claim?.status ?? 'submitted');
  const [reference, setReference] = useState(claim?.scheme_reference ?? '');
  const [reason, setReason] = useState(claim?.rejection_reason ?? '');
  const [notes, setNotes] = useState(claim?.notes ?? '');
  const membershipId = claim?.membership_id ?? invoice.membership_id ?? (memberships.data ?? []).find((m) => isCurrent(m, todayISO()))?.id ?? '';
  const cents = parseZAR(amount);
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!cents || !membershipId) return;
      const ok = await attempt(() => save.mutateAsync({
        id: claim?.id, invoice_id: invoice.id, membership_id: membershipId, submitted_on: submittedOn, claimed_cents: cents, status,
        scheme_reference: reference.trim() || null, rejection_reason: status === 'rejected' ? reason.trim() || null : null, notes: notes.trim() || null,
      }));
      if (ok) onDone();
    }}>
      {!claim ? <p className="muted small">Submit the claim on the medical aid's own portal (or your usual way), then record it here to keep track.</p> : null}
      <div className="row-2">
        <Field id="cl-date" label="Submitted on"><input id="cl-date" className="input" type="date" value={submittedOn} onChange={(e) => setSubmittedOn(e.target.value)} /></Field>
        <Field id="cl-amount" label="Amount claimed"><MoneyInput id="cl-amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      <Field id="cl-ref" label="Scheme's reference" optional><input id="cl-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      {claim ? (
        <Field id="cl-status" label="Status">
          <select id="cl-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as ClaimStatus)}>
            {(Object.keys(CLAIM_STATUS_LABEL) as ClaimStatus[]).map((s) => <option key={s} value={s}>{CLAIM_STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
      ) : null}
      {status === 'rejected' ? (
        <Field id="cl-reason" label="Why it was rejected" error={!reason.trim() ? 'Enter the reason the scheme gave' : undefined}>
          <textarea id="cl-reason" className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
      <Field id="cl-notes" label="Notes" optional><textarea id="cl-notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {!membershipId ? <p className="alert alert-warn">This patient has no current medical aid on file.</p> : null}
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || !cents || !membershipId || (status === 'rejected' && !reason.trim()) || save.isPending}>
        {claim ? 'Save claim' : 'Record claim'}
      </button>
      {claim ? (
        <>
          {del.isError ? <p className="alert alert-error">{friendlyError(del.error)}</p> : null}
          <button type="button" className="btn btn-link btn-danger-text" disabled={del.isPending} onClick={async () => {
            if (!window.confirm('Remove this claim from the record? Scheme payments linked to it must be removed first. The change log keeps it.')) return;
            if (await attempt(() => del.mutateAsync(claim.id))) onDone();
          }}>Remove claim</button>
        </>
      ) : null}
    </form>
  );
}

function VoidForm({ invoice, onDone }: { invoice: InvoiceWithDetails; onDone: () => void }) {
  const online = useOnline();
  const voidIt = useVoidInvoice();
  const [reason, setReason] = useState('');
  const blocked = invoice.payments.length > 0 ? 'payments' : invoice.claims.length > 0 ? 'claims' : null;
  if (blocked) {
    return (
      <div className="form">
        <p>This invoice has {blocked === 'payments' ? 'payments recorded' : 'a medical aid claim recorded'}, so it can't be voided yet.</p>
        <p className="muted">If they were recorded by mistake, remove them first (the change log keeps a copy). If the money was really received, keep the invoice and issue a credit or refund instead.</p>
        <button type="button" className="btn btn-secondary btn-block" onClick={onDone}>OK</button>
      </div>
    );
  }
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (await attempt(() => voidIt.mutateAsync({ id: invoice.id, reason }))) onDone();
    }}>
      <p className="muted">{invoice.number} keeps its number and stays on record, marked VOID with your reason.</p>
      <Field id="void-reason" label="Reason"><textarea id="void-reason" className="input" rows={2} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Billed to the wrong patient" /></Field>
      {voidIt.isError ? <p className="alert alert-error" role="alert">{friendlyError(voidIt.error)}</p> : null}
      <button type="submit" className="btn btn-danger btn-block" disabled={!online || !reason.trim() || voidIt.isPending}>Void {invoice.number}</button>
    </form>
  );
}

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const online = useOnline();
  const q = useInvoice(id);
  const schemes = useSchemes();
  const deletePayment = useDeletePayment();
  const duplicate = useSaveDraft();
  const [sheet, setSheet] = useState<null | { kind: 'payment'; payer: Payer; claimId?: string; amount: number } | { kind: 'claim'; claim?: Claim } | { kind: 'void' } | { kind: 'sent' }>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.isError) return <p className="alert alert-error">Couldn't load this invoice. {friendlyError(q.error)}</p>;
  if (!q.data) return <div className="page" aria-busy="true" />;
  const inv = q.data;

  if (inv.status === 'draft') {
    return (
      <div className="page">
        <PageHeader title="Draft invoice" back="/billing" sub="Not issued yet: no number, and not sent" />
        <div className="card list-row static">
          <span className="list-main"><strong>{formatZAR(Number(inv.total_cents))}</strong><span className="muted small">{inv.invoice_lines.length} line{inv.invoice_lines.length === 1 ? '' : 's'}</span></span>
          <StatusPill status="draft" />
        </div>
        <Link className="btn btn-primary btn-block" to={`/billing/${inv.id}/edit`}>Continue editing</Link>
      </div>
    );
  }

  const status = displayStatus({ status: inv.status, total_cents: Number(inv.total_cents), paid_cents: inv.payments.reduce((s, p) => s + Number(p.amount_cents), 0), balance_cents: Number(inv.total_cents) - inv.payments.reduce((s, p) => s + Number(p.amount_cents), 0), is_overdue: inv.status === 'issued' && !!inv.due_date && inv.due_date < todayISO() });
  const split = accountSplit(Number(inv.total_cents), inv.payments, inv.claims);
  const patient = inv.patient_snapshot!;
  const tax = isTaxInvoice(inv);
  const schemeLabel = inv.membership_snapshot?.scheme_name ?? schemes.data?.find((s) => s.id === inv.membership_snapshot?.scheme_id)?.name ?? 'Medical aid';
  const shareText = invoiceShareText({ firstName: patient.preferred_name || patient.first_name, number: inv.number!, amountCents: Math.max(split.balance, 0) || Number(inv.total_cents), practiceName: inv.seller_snapshot?.practice_name ?? 'the practice', taxInvoice: tax });

  async function pdf(): Promise<File> {
    return invoicePdfFile({ invoice: inv, logoDataUrl: await logoDataUrl() }, invoiceFileName(inv.number!));
  }
  async function onShare() {
    setBusy(true);
    setPdfError(null);
    try {
      const outcome = await shareOrDownload(await pdf(), `${tax ? 'Tax invoice' : 'Invoice'} ${inv.number}`, shareText);
      if (outcome === 'downloaded') setSheet({ kind: 'sent' });
    } catch (e) {
      setPdfError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title={<span className={inv.status === 'void' ? 'struck' : ''}>{inv.number}</span>} back="/billing"
        sub={`${tax ? 'Tax invoice' : 'Invoice'} · ${formatDate(inv.issue_date!)}`}>
        <StatusPill status={status} />
      </PageHeader>

      {inv.status === 'void' ? <p className="alert alert-error">Voided {inv.voided_at ? formatDate(inv.voided_at.slice(0, 10)) : ''}: {inv.void_reason}</p> : null}

      <Link to={`/patients/${inv.patient_id}`} className="card list-row">
        <span className="list-icon"><Icon name="person" /></span>
        <span className="list-main wrap">
          <strong>{patient.first_name} {patient.last_name}</strong>
          <span className="muted small">{[patient.file_no, inv.bill_to === 'medical_aid' ? `${schemeLabel} · ${inv.membership_snapshot?.member_no ?? ''}` : 'Cash'].filter(Boolean).join(' · ')}</span>
        </span>
        <Icon name="chevron" className="muted" />
      </Link>

      <dl className="summary card">
        {Number(inv.vat_cents) > 0 || tax ? (
          <>
            <div><dt>Subtotal</dt><dd className="amount">{formatZAR(Number(inv.subtotal_cents))}</dd></div>
            <div><dt>VAT ({formatRate(inv.vat_rate_bp)})</dt><dd className="amount">{formatZAR(Number(inv.vat_cents))}</dd></div>
          </>
        ) : null}
        <div><dt>Total</dt><dd className="amount">{formatZAR(Number(inv.total_cents))}</dd></div>
        <div><dt>Due</dt><dd>{inv.due_date ? formatDate(inv.due_date) : '—'}</dd></div>
        {inv.bill_to === 'medical_aid' ? (
          <>
            <div><dt>Paid by scheme</dt><dd className="amount">{formatZAR(split.schemePaid)}</dd></div>
            <div><dt>Paid by patient</dt><dd className="amount">{formatZAR(split.patientPaid)}</dd></div>
          </>
        ) : (
          <div><dt>Paid</dt><dd className="amount">{formatZAR(split.patientPaid + split.schemePaid)}</dd></div>
        )}
        <div className="summary-balance">
          <dt>{inv.status === 'void' ? 'Nothing owed (void)' : 'Balance'}</dt>
          <dd className="amount">{formatZAR(inv.status === 'void' ? 0 : Math.max(split.balance, 0))}</dd>
        </div>
        {inv.bill_to === 'medical_aid' && inv.status === 'issued' && split.balance > 0 ? (
          <p className="small muted" style={{ gridColumn: '1 / -1' }}>
            {split.schemeOutstanding > 0 ? `Waiting on ${schemeLabel} for ${formatZAR(split.schemeOutstanding)}. ` : ''}
            {split.patientOwes > 0 ? `The patient owes ${formatZAR(split.patientOwes)}.` : ''}
          </p>
        ) : null}
      </dl>

      <div className="detail-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void onShare()}><Icon name="chat" /> {busy ? 'Preparing…' : 'Share PDF'}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={async () => { try { downloadFile(await pdf()); } catch (e) { setPdfError(friendlyError(e)); } }}><Icon name="download" /> Download</button>
        {inv.status === 'issued' && split.balance > 0 ? (
          <button type="button" className="btn btn-secondary" onClick={() => setSheet({ kind: 'payment', payer: inv.bill_to === 'medical_aid' && split.schemeOutstanding > 0 ? 'medical_aid' : 'patient', amount: split.schemeOutstanding > 0 ? split.schemeOutstanding : split.balance })}>
            <Icon name="cash" /> Record payment
          </button>
        ) : null}
      </div>
      {pdfError ? <p className="alert alert-error">{pdfError}</p> : null}

      {inv.bill_to === 'medical_aid' && inv.status === 'issued' ? (
        <section className="section">
          <div className="section-head"><h2>Medical aid claim</h2>{inv.claims.length === 0 ? <button type="button" className="btn btn-link" onClick={() => setSheet({ kind: 'claim' })}>+ Record claim</button> : null}</div>
          {inv.claims.length === 0 ? <p className="muted small">Not claimed yet. Once you've submitted it to {schemeLabel}, record it here to track it.</p> : (
            <ul className="list card">
              {inv.claims.map((c) => (
                <li key={c.id}>
                  <button type="button" className="list-row" onClick={() => setSheet({ kind: 'claim', claim: c })}>
                    <span className="list-main wrap">
                      <strong>{formatZAR(Number(c.claimed_cents))} claimed · {formatDate(c.submitted_on)}</strong>
                      <span className="muted small">
                        {c.scheme_reference ? `Ref ${c.scheme_reference} · ` : ''}Scheme paid {formatZAR(claimPaidCents(c, inv.payments))}
                        {c.status === 'rejected' && c.rejection_reason ? ` · ${c.rejection_reason}` : ''}
                      </span>
                    </span>
                    <span className={`pill pill-${CLAIM_STATUS_TONE[c.status]}`}>{CLAIM_STATUS_LABEL[c.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <section className="section">
        <h2>Lines</h2>
        <ul className="list card">
          {inv.invoice_lines.map((l) => (
            <li key={l.id} className="list-row static">
              <span className="list-main wrap">
                <strong>{l.description}</strong>
                <span className="muted small">
                  {[l.service_date && formatDate(l.service_date), l.tariff_code && `Code ${l.tariff_code}`, l.icd10_codes.length > 0 && `ICD-10 ${l.icd10_codes.join(', ')}`, l.nappi_code && `NAPPI ${l.nappi_code}`, Number(l.quantity) !== 1 && `${formatQuantity(Number(l.quantity))} × ${formatZAR(Number(l.unit_price_cents))}`].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="amount">{formatZAR(Number(l.amount_cents))}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="section">
        <h2>Payments</h2>
        {inv.payments.length === 0 ? <p className="muted small">No payments yet.</p> : (
          <ul className="list card">
            {inv.payments.map((p) => (
              <li key={p.id} className="row-with-action">
                <span className="list-row static">
                  <span className="list-main wrap">
                    <strong>{formatZAR(Number(p.amount_cents))} · {p.payer === 'medical_aid' ? schemeLabel : 'Patient'}</strong>
                    <span className="muted small">{formatDate(p.paid_on)} · {METHOD_LABEL[p.method]}{p.reference ? ` · ${p.reference}` : ''}</span>
                  </span>
                </span>
                {inv.status === 'issued' ? (
                  <button type="button" className="btn btn-link btn-danger-text" disabled={!online || deletePayment.isPending} onClick={() => {
                    if (window.confirm(`Remove this ${formatZAR(Number(p.amount_cents))} payment? Only if it was recorded by mistake. The change log keeps a copy.`)) void attempt(() => deletePayment.mutateAsync(p.id));
                  }}>Remove</button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {deletePayment.isError ? <p className="alert alert-error">{friendlyError(deletePayment.error)}</p> : null}
      </section>

      {inv.notes ? <section className="section"><h2>Notes</h2><p className="card note-body" style={{ padding: 14 }}>{inv.notes}</p></section> : null}

      <div className="detail-actions">
        <button type="button" className="btn btn-secondary" disabled={!online || duplicate.isPending} onClick={async () => {
          await attempt(async () => {
            const newId = await duplicate.mutateAsync({
              patient_id: inv.patient_id, encounter_id: inv.encounter_id, bill_to: inv.bill_to, membership_id: inv.membership_id, notes: inv.notes,
              lines: inv.invoice_lines.map((l) => ({ position: l.position, description: l.description, tariff_code: l.tariff_code, icd10_codes: l.icd10_codes, nappi_code: l.nappi_code, service_date: l.service_date, quantity: Number(l.quantity), unit_price_cents: Number(l.unit_price_cents) })),
            });
            navigate(`/billing/${newId}/edit`);
          });
        }}>Duplicate as new draft</button>
        {inv.status === 'issued' ? <button type="button" className="btn btn-link btn-danger-text" onClick={() => setSheet({ kind: 'void' })}>Void invoice</button> : null}
      </div>
      {duplicate.isError ? <p className="alert alert-error">{friendlyError(duplicate.error)}</p> : null}

      <Sheet open={sheet?.kind === 'payment'} onClose={() => setSheet(null)} title={`Payment for ${inv.number}`}>
        {sheet?.kind === 'payment' ? <PaymentForm invoice={inv} defaults={{ payer: sheet.payer, claimId: sheet.claimId, amountCents: sheet.amount }} onDone={() => setSheet(null)} /> : null}
      </Sheet>
      <Sheet open={sheet?.kind === 'claim'} onClose={() => setSheet(null)} title={sheet?.kind === 'claim' && sheet.claim ? 'Claim' : 'Record claim'}>
        {sheet?.kind === 'claim' ? <ClaimForm invoice={inv} claim={sheet.claim} onDone={() => setSheet(null)} /> : null}
      </Sheet>
      <Sheet open={sheet?.kind === 'void'} onClose={() => setSheet(null)} title={`Void ${inv.number}?`}>
        {sheet?.kind === 'void' ? <VoidForm invoice={inv} onDone={() => setSheet(null)} /> : null}
      </Sheet>
      <Sheet open={sheet?.kind === 'sent'} onClose={() => setSheet(null)} title="PDF downloaded">
        {sheet?.kind === 'sent' ? (
          <div className="form">
            <p className="muted">This device can't attach files to WhatsApp directly. The PDF is in your downloads: attach it in WhatsApp or email.</p>
            <a className="btn btn-primary btn-block" href={whatsAppLink(patient.phone, shareText)} target="_blank" rel="noopener noreferrer"><Icon name="chat" /> Open WhatsApp</a>
            <button type="button" className="btn btn-secondary btn-block" onClick={() => void navigator.clipboard?.writeText(shareText)}>Copy message</button>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
