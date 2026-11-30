import { useRef, useState, type ReactNode } from 'react';
import { compressPhoto } from '../../lib/images';
import { centsToDecimal, parseZAR } from '../../lib/money';
import { todayISO } from '../../lib/dates';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../../lib/expenseCategories';
import { METHOD_LABEL } from '../../lib/billing';
import type { ExpenseInput } from '../../lib/api';
import type { PaymentMethod } from '../../lib/types';
import { Field } from '../../ui/Field';
import { MoneyInput } from '../../ui/MoneyInput';
import { Icon } from '../../ui/Icon';
import { Sheet } from '../../ui/Sheet';
import { ActionBar } from '../../ui/ActionBar';

const toInput = (cents: number | undefined) => (cents ? centsToDecimal(cents).replace('.', ',') : '');

export function ExpenseForm({ initial, existingReceiptUrl, submitLabel, canSave, confirmWithoutPhoto, onSubmit, children }: {
  initial?: Partial<ExpenseInput>;
  existingReceiptUrl?: string | null;
  submitLabel: string;
  canSave: boolean;
  confirmWithoutPhoto?: boolean;
  onSubmit: (values: ExpenseInput, photo: Blob | null) => Promise<void>;
  children?: ReactNode;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [amount, setAmount] = useState(toInput(initial?.amount_cents));
  const [vat, setVat] = useState(toInput(initial?.vat_cents));
  const [category, setCategory] = useState<ExpenseCategory | ''>(initial?.category ?? '');
  const [spentOn, setSpentOn] = useState(initial?.spent_on ?? todayISO());
  const [supplier, setSupplier] = useState(initial?.supplier ?? '');
  const [method, setMethod] = useState<PaymentMethod>(initial?.payment_method ?? 'card');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [askNoPhoto, setAskNoPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const small = await compressPhoto(file);
      setPhoto(small);
      setPhotoUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(small);
      });
      setTimeout(() => amountRef.current?.focus(), 50); // next: the amount
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : String(err));
    } finally {
      setPhotoBusy(false);
      if (cameraRef.current) cameraRef.current.value = '';
      if (galleryRef.current) galleryRef.current.value = '';
    }
  }

  function check(): ExpenseInput | null {
    const e: Record<string, string> = {};
    const cents = parseZAR(amount);
    const vatCents = vat.trim() === '' ? 0 : parseZAR(vat);
    if (!cents || cents <= 0) e.amount = 'Enter the amount on the slip';
    if (vatCents === null) e.vat = 'Enter the VAT amount, or leave it empty';
    else if (cents && vatCents > cents) e.vat = "VAT can't be more than the total";
    if (!category) e.category = 'Choose what it was for';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(spentOn)) e.spent_on = 'Choose the date';
    setErrors(e);
    if (Object.keys(e).length) return null;
    return {
      spent_on: spentOn, amount_cents: cents!, vat_cents: vatCents ?? 0, category: category as ExpenseCategory,
      supplier: supplier.trim() || null, description: description.trim() || null, payment_method: method,
    };
  }

  async function save(v: ExpenseInput) {
    setSaving(true);
    setSaveError(null);
    try {
      await onSubmit(v, photo);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err));
    } finally {
      setSaving(false);
    }
  }

  const shown = photoUrl ?? existingReceiptUrl ?? null;

  return (
    <div className="form has-action-bar">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(ev) => void onPhoto(ev.target.files?.[0])} />
      <input ref={galleryRef} type="file" accept="image/*" hidden data-testid="receipt-picker" onChange={(ev) => void onPhoto(ev.target.files?.[0])} />
      {shown ? (
        <div className="receipt-preview card">
          <a href={shown} target="_blank" rel="noreferrer" aria-label="Open the receipt photo"><img src={shown} alt="Receipt" /></a>
          <div className="receipt-preview-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => cameraRef.current?.click()} disabled={photoBusy}>
              <Icon name="camera" size={18} /> {photoUrl ? 'Retake' : 'Replace photo'}
            </button>
            <button type="button" className="btn btn-link" onClick={() => galleryRef.current?.click()} disabled={photoBusy}>Choose from photos</button>
          </div>
        </div>
      ) : (
        <div className="snap">
          <button type="button" className="snap-btn" onClick={() => cameraRef.current?.click()} disabled={photoBusy}>
            <Icon name="camera" size={36} />
            <strong>{photoBusy ? 'Preparing photo…' : 'Snap receipt'}</strong>
          </button>
          <button type="button" className="btn btn-link" onClick={() => galleryRef.current?.click()} disabled={photoBusy}>Choose from photos instead</button>
        </div>
      )}
      {photoError ? <p className="alert alert-error">{photoError}</p> : null}

      <div className="row-2">
        <Field id="x-amount" label="Amount" error={errors.amount}>
          <MoneyInput id="x-amount" ref={amountRef} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field id="x-vat" label="VAT, if shown" error={errors.vat}>
          <MoneyInput id="x-vat" value={vat} onChange={(e) => setVat(e.target.value)} />
        </Field>
      </div>

      <div className="field">
        <span className="label" id="x-cat-label">What was it for?</span>
        <div className="cat-grid" role="radiogroup" aria-labelledby="x-cat-label">
          {EXPENSE_CATEGORIES.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={category === c.value} className={`cat${category === c.value ? ' is-active' : ''}`} onClick={() => setCategory(c.value)}>
              <Icon name={c.icon} size={26} />
              <span>{c.label}</span>
            </button>
          ))}
        </div>
        {errors.category ? <span className="error-text">{errors.category}</span> : null}
      </div>

      <div className="row-2">
        <Field id="x-date" label="Date" error={errors.spent_on}>
          <input id="x-date" className="input" type="date" max={todayISO()} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
        </Field>
        <Field id="x-supplier" label="Supplier" optional>
          <input id="x-supplier" className="input" autoComplete="off" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
        </Field>
      </div>

      <div className="field">
        <span className="label" id="x-method-label">Paid by</span>
        <div className="segmented" role="radiogroup" aria-labelledby="x-method-label">
          {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={method === m} className={`seg${method === m ? ' is-active' : ''}`} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</button>
          ))}
        </div>
      </div>

      <Field id="x-desc" label="Note" optional>
        <input id="x-desc" className="input" autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>

      {saveError ? <p className="alert alert-error" role="alert">Couldn't save. {saveError}</p> : null}
      {children}

      <ActionBar>
        <button type="button" className="btn btn-primary btn-block" disabled={!canSave || saving || photoBusy} onClick={() => {
          const v = check();
          if (!v) return;
          if (confirmWithoutPhoto && !photo && !existingReceiptUrl) setAskNoPhoto(true);
          else void save(v);
        }}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </ActionBar>

      <Sheet open={askNoPhoto} onClose={() => setAskNoPhoto(false)} title="Save without a receipt photo?">
        <p>A photo of the slip is your proof for SARS. You can add one later from the expense.</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={() => { setAskNoPhoto(false); cameraRef.current?.click(); }}>Add photo</button>
          <button type="button" className="btn btn-primary grow" onClick={() => { setAskNoPhoto(false); const v = check(); if (v) void save(v); }}>Save anyway</button>
        </div>
      </Sheet>
    </div>
  );
}
