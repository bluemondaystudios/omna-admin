import { useEffect } from 'react';
import { attempt } from '../../lib/attempt';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { usePrefixLocks, useSaveSettings, useSettings } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { useOnline } from '../../lib/useOnline';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { Icd10Import } from './Icd10Import';

const text = (max = 200) => z.string().trim().max(max).transform((v) => (v === '' ? null : v));
const required = (msg: string, max = 200) => z.string().trim().min(1, msg).max(max);
const whole = (msg: string, min: number, max: number) =>
  z.string().trim().refine((v) => /^\d{1,4}$/.test(v) && Number(v) >= min && Number(v) <= max, msg).transform(Number);

const schema = z
  .object({
    practice_name: required('Enter the practice name'),
    legal_name: text(),
    practice_no: text(20),
    registration_no: text(50),
    address: required('Enter the practice address', 300),
    phone: required('Enter a phone number', 30),
    alt_phone: text(30),
    email: required('Enter an email address').refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'That email address looks incomplete'),
    bank_name: text(100),
    account_name: text(100),
    account_no: text(30),
    branch_code: text(20),
    account_type: text(50),
    vat_registered: z.boolean(),
    vat_no: text(20),
    vat_rate: z.string().trim().refine((v) => /^\d{1,2}(\.\d{1,2})?$/.test(v), 'Enter the VAT rate, e.g. 15').transform((v) => Math.round(Number(v) * 100)),
    file_prefix: required('Enter a prefix, e.g. OC-', 10),
    invoice_prefix: required('Enter a prefix, e.g. INV-', 10),
    payment_terms_days: whole('Enter a number of days, e.g. 30', 0, 365),
    invoice_footer: text(200),
    financial_year_start_month: z.string().transform(Number),
    idle_sign_out_minutes: whole('Between 5 and 240 minutes', 5, 240),
    require_mfa: z.boolean(),
    use_accounting: z.boolean(),
    diary_start: z.string().regex(/^\d{2}:\d{2}/, 'Choose the opening time'),
    diary_end: z.string().regex(/^\d{2}:\d{2}/, 'Choose the closing time'),
    slot_minutes: z.string().transform(Number),
  })
  .refine((v) => !v.vat_registered || v.vat_no, { path: ['vat_no'], message: 'A VAT-registered practice must show its VAT number on invoices' })
  .refine((v) => v.diary_end.slice(0, 5) > v.diary_start.slice(0, 5), { path: ['diary_end'], message: 'Closing time must be after opening time' });
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function SettingsPage() {
  const online = useOnline();
  const staff = useStaff();
  const canEdit = !!staff?.is_admin;
  const q = useSettings();
  const locks = usePrefixLocks();
  const save = useSaveSettings();
  const { register, handleSubmit, reset, watch, formState } = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(schema) });
  const e = formState.errors;
  const vatOn = watch('vat_registered');

  useEffect(() => {
    const s = q.data;
    if (!s) return;
    const t = (v: string | null) => v ?? '';
    reset({
      practice_name: s.practice_name, legal_name: t(s.legal_name), practice_no: t(s.practice_no), registration_no: t(s.registration_no),
      address: s.address, phone: s.phone, alt_phone: t(s.alt_phone), email: s.email,
      bank_name: t(s.bank_name), account_name: t(s.account_name), account_no: t(s.account_no), branch_code: t(s.branch_code), account_type: t(s.account_type),
      vat_registered: s.vat_registered, vat_no: t(s.vat_no), vat_rate: String(s.vat_rate_bp / 100),
      file_prefix: s.file_prefix, invoice_prefix: s.invoice_prefix, payment_terms_days: String(s.payment_terms_days),
      invoice_footer: t(s.invoice_footer), financial_year_start_month: String(s.financial_year_start_month),
      idle_sign_out_minutes: String(s.idle_sign_out_minutes),
      require_mfa: !!s.require_mfa,
      use_accounting: !!s.use_accounting,
      diary_start: (s.diary_start ?? '09:00').slice(0, 5), diary_end: (s.diary_end ?? '18:00').slice(0, 5), slot_minutes: String(s.slot_minutes ?? 60),
    });
  }, [q.data, reset]);

  if (q.isError) return <p className="alert alert-error">Couldn't load settings. {friendlyError(q.error)}</p>;
  if (!q.data) return <div className="page" aria-busy="true" />;

  return (
    <form
      className="page form has-action-bar"
      noValidate
      onSubmit={handleSubmit(async ({ vat_rate, ...values }) => {
        await attempt(() => save.mutateAsync({ ...values, vat_rate_bp: vat_rate }));
      })}
    >
      <PageHeader title="Settings" back="/more" sub={canEdit ? 'Shown on invoices and statements' : 'Only an admin can change these'} />

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Practice</legend>
        <Field id="s-name" label="Practice name" error={e.practice_name?.message}><input id="s-name" className="input" {...register('practice_name')} /></Field>
        <Field id="s-legal" label="Legal name" optional hint="If different, e.g. the company name"><input id="s-legal" className="input" {...register('legal_name')} /></Field>
        <div className="row-2">
          <Field id="s-pno" label="Practice number" optional hint="BHF / PCNS, needed for medical aid claims"><input id="s-pno" className="input" inputMode="numeric" {...register('practice_no')} /></Field>
          <Field id="s-reg" label="Company registration" optional><input id="s-reg" className="input" {...register('registration_no')} /></Field>
        </div>
        <Field id="s-addr" label="Address" error={e.address?.message}><textarea id="s-addr" className="input" rows={2} {...register('address')} /></Field>
        <div className="row-2">
          <Field id="s-phone" label="Phone" error={e.phone?.message}><input id="s-phone" className="input" type="tel" inputMode="tel" {...register('phone')} /></Field>
          <Field id="s-alt" label="Other phone" optional><input id="s-alt" className="input" type="tel" inputMode="tel" {...register('alt_phone')} /></Field>
        </div>
        <Field id="s-email" label="Email" error={e.email?.message}><input id="s-email" className="input" type="email" inputMode="email" autoCapitalize="none" {...register('email')} /></Field>
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>VAT</legend>
        <label className="check"><input type="checkbox" {...register('vat_registered')} /> The practice is VAT-registered</label>
        <p className="muted small">
          {vatOn
            ? 'Invoices issued from now on say “TAX INVOICE”, show the VAT number, and add VAT to the prices you type.'
            : 'Invoices say “INVOICE” and show no VAT. Invoices already issued never change.'}
        </p>
        {vatOn ? (
          <div className="row-2">
            <Field id="s-vatno" label="VAT number" error={e.vat_no?.message}><input id="s-vatno" className="input" inputMode="numeric" {...register('vat_no')} /></Field>
            <Field id="s-vatrate" label="VAT rate (%)" error={e.vat_rate?.message}><input id="s-vatrate" className="input" inputMode="decimal" {...register('vat_rate')} /></Field>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Bank details for invoices</legend>
        <div className="row-2">
          <Field id="s-bank" label="Bank" optional><input id="s-bank" className="input" {...register('bank_name')} /></Field>
          <Field id="s-acctype" label="Account type" optional><input id="s-acctype" className="input" placeholder="Cheque / Current" {...register('account_type')} /></Field>
        </div>
        <Field id="s-accname" label="Account name" optional><input id="s-accname" className="input" {...register('account_name')} /></Field>
        <div className="row-2">
          <Field id="s-accno" label="Account number" optional><input id="s-accno" className="input" inputMode="numeric" {...register('account_no')} /></Field>
          <Field id="s-branch" label="Branch code" optional><input id="s-branch" className="input" inputMode="numeric" {...register('branch_code')} /></Field>
        </div>
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Numbering and invoices</legend>
        <div className="row-2">
          <Field id="s-fprefix" label="File number prefix" error={e.file_prefix?.message} hint={locks.data?.file_prefix_locked ? 'Locked: patients already have file numbers' : `e.g. ${watch('file_prefix') || 'OC-'}00001`}>
            <input id="s-fprefix" className="input" disabled={locks.data?.file_prefix_locked !== false} {...register('file_prefix')} />
          </Field>
          <Field id="s-iprefix" label="Invoice prefix" error={e.invoice_prefix?.message} hint={locks.data?.invoice_prefix_locked ? 'Locked: invoices have been issued' : `e.g. ${watch('invoice_prefix') || 'INV-'}0001`}>
            <input id="s-iprefix" className="input" disabled={locks.data?.invoice_prefix_locked !== false} {...register('invoice_prefix')} />
          </Field>
        </div>
        <Field id="s-terms" label="Payment terms (days)" error={e.payment_terms_days?.message}><input id="s-terms" className="input" inputMode="numeric" {...register('payment_terms_days')} /></Field>
        <Field id="s-footer" label="Invoice footer" optional><input id="s-footer" className="input" {...register('invoice_footer')} /></Field>
        <Field id="s-fy" label="Financial year starts in">
          <select id="s-fy" className="input" {...register('financial_year_start_month')}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Diary</legend>
        <div className="row-2">
          <Field id="s-open" label="Opens" error={e.diary_start?.message}><input id="s-open" className="input" type="time" {...register('diary_start')} /></Field>
          <Field id="s-close" label="Closes" error={e.diary_end?.message}><input id="s-close" className="input" type="time" {...register('diary_end')} /></Field>
        </div>
        <Field id="s-slot" label="Slot length">
          <select id="s-slot" className="input" {...register('slot_minutes')}>
            {[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </Field>
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Accounting</legend>
        <label className="check"><input type="checkbox" {...register('use_accounting')} /> Use billing and accounting</label>
        <p className="muted small">
          {watch('use_accounting')
            ? 'On: Billing (invoices, payments, claims), Expenses and Reports with the tax-year pack are in the menus.'
            : 'Off: those screens are hidden, so the app is about patients, cases and the team. Nothing is deleted; switch it on any time.'}
        </p>
      </fieldset>

      <fieldset className="fieldset card" disabled={!canEdit}>
        <legend>Security</legend>
        <label className="check"><input type="checkbox" {...register('require_mfa')} /> Require a code from an authenticator app at sign-in</label>
        <p className="muted small">
          {watch('require_mfa')
            ? 'On: after their password, everyone types a 6-digit code from an app like Google Authenticator. Each person links the app the next time they sign in.'
            : 'Off: email and password only. Recommended on once real patient records are in, because it stops anyone who learns a password from getting in.'}
        </p>
        <Field id="s-idle" label="Sign out after this many idle minutes" error={e.idle_sign_out_minutes?.message} hint="Protects shared computers at reception">
          <input id="s-idle" className="input" inputMode="numeric" {...register('idle_sign_out_minutes')} />
        </Field>
      </fieldset>

      {canEdit ? <Icd10Import /> : null}

      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      {save.isSuccess && !formState.isDirty ? <p className="alert alert-info" role="status">Settings saved.</p> : null}

      {canEdit ? (
        <ActionBar>
          <button type="submit" className="btn btn-primary grow" disabled={!online || formState.isSubmitting || !formState.isDirty}>
            {formState.isSubmitting ? 'Saving…' : 'Save settings'}
          </button>
        </ActionBar>
      ) : null}
    </form>
  );
}
