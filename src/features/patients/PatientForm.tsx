import { useForm } from 'react-hook-form';
import { attempt } from '../../lib/attempt';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useSavePatient } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { useOnline } from '../../lib/useOnline';
import { parseSaId } from '../../lib/saId';
import { centsToDecimal, parseZAR } from '../../lib/money';
import type { Patient } from '../../lib/types';
import { Field } from '../../ui/Field';
import { ActionBar } from '../../ui/ActionBar';
import { ReferrerPicker } from '../referrals/ReferrersPage';

const optional = (max = 200) => z.string().trim().max(max).transform((v) => (v === '' ? null : v));

const schema = z
  .object({
    first_name: z.string().trim().min(1, 'Enter the first name').max(100),
    last_name: z.string().trim().min(1, 'Enter the surname').max(100),
    preferred_name: optional(100),
    id_number: z
      .string()
      .transform((v) => v.replace(/\s/g, ''))
      .refine((v) => v === '' || parseSaId(v) !== null, "That isn't a valid SA ID number. Check it, or use the passport field instead.")
      .transform((v) => (v === '' ? null : v)),
    passport_no: optional(30),
    date_of_birth: z.string().transform((v) => (v === '' ? null : v)),
    sex: z.enum(['', 'female', 'male', 'other']).transform((v) => (v === '' ? null : v)),
    phone: optional(30),
    alt_phone: optional(30),
    email: z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'That email address looks incomplete')
      .transform((v) => (v === '' ? null : v)),
    address: optional(300),
    language: optional(50),
    next_of_kin_name: optional(100),
    next_of_kin_phone: optional(30),
    next_of_kin_relationship: optional(50),
    admin_notes: optional(1000),
    referrer_id: z.string().transform((v) => (v === '' ? null : v)),
    file_no: optional(30),
    town: optional(80),
    payment_type: z.enum(['', 'medical_aid', 'cash', 'eft']).transform((v) => (v === '' ? null : v)),
    cash_rate: z.string().trim().refine((v) => v === '' || (parseZAR(v) ?? -1) >= 0, 'Enter the rate as an amount, e.g. 650 or 650.00')
      .transform((v) => (v === '' ? null : parseZAR(v))),
  })
  .refine((v) => v.phone || v.alt_phone || v.email, { path: ['phone'], message: 'Add at least a phone number or an email, so the practice can reach them' });

type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const blank = (v: string | null | undefined) => v ?? '';

export function PatientForm({ patient, prefill, onSaved }: { patient?: Patient; prefill?: Partial<Pick<Patient, 'first_name' | 'last_name' | 'phone'>>; onSaved: (p: Patient) => void }) {
  const online = useOnline();
  const save = useSavePatient();
  const { register, handleSubmit, formState, getValues, setValue, watch } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: {
      first_name: blank(patient?.first_name ?? prefill?.first_name),
      last_name: blank(patient?.last_name ?? prefill?.last_name),
      preferred_name: blank(patient?.preferred_name),
      id_number: blank(patient?.id_number),
      passport_no: blank(patient?.passport_no),
      date_of_birth: blank(patient?.date_of_birth),
      sex: patient?.sex ?? '',
      phone: blank(patient?.phone ?? prefill?.phone),
      alt_phone: blank(patient?.alt_phone),
      email: blank(patient?.email),
      address: blank(patient?.address),
      language: blank(patient?.language),
      next_of_kin_name: blank(patient?.next_of_kin_name),
      next_of_kin_phone: blank(patient?.next_of_kin_phone),
      next_of_kin_relationship: blank(patient?.next_of_kin_relationship),
      admin_notes: blank(patient?.admin_notes),
      referrer_id: blank(patient?.referrer_id),
      file_no: '',
      town: blank(patient?.town),
      payment_type: patient?.payment_type ?? '',
      cash_rate: patient?.cash_rate_cents == null ? '' : centsToDecimal(patient.cash_rate_cents),
    },
  });
  const e = formState.errors;

  // A valid SA ID fills in date of birth and sex (only if they're still empty)
  const idField = register('id_number', {
    onBlur: () => {
      const info = parseSaId(getValues('id_number'));
      if (!info) return;
      if (!getValues('date_of_birth')) setValue('date_of_birth', info.dateOfBirth);
      if (!getValues('sex')) setValue('sex', info.sex);
    },
  });

  return (
    <form
      className="form has-action-bar"
      noValidate
      onSubmit={handleSubmit(async (values) => {
        let saved: Patient | undefined;
        const { cash_rate, file_no, ...rest } = values;
        // A file number can only be typed in when registering; left empty, the database gives the next one
        const row = { ...rest, cash_rate_cents: cash_rate, ...(patient ? {} : { file_no }) };
        if (await attempt(async () => (saved = await save.mutateAsync({ id: patient?.id, ...row })))) onSaved(saved!);
      })}
    >
      <fieldset className="fieldset card">
        <legend>Patient</legend>
        {!patient ? (
          <Field id="p-file" label="File number" optional error={e.file_no?.message} hint="Leave empty for the next number. It can't be changed later.">
            <input id="p-file" className="input" autoComplete="off" autoCapitalize="characters" {...register('file_no')} />
          </Field>
        ) : null}
        <div className="row-2">
          <Field id="p-first" label="First name" error={e.first_name?.message}>
            <input id="p-first" className="input" autoComplete="off" autoFocus={!patient} {...register('first_name')} />
          </Field>
          <Field id="p-last" label="Surname" error={e.last_name?.message}>
            <input id="p-last" className="input" autoComplete="off" {...register('last_name')} />
          </Field>
        </div>
        <Field id="p-pref" label="Preferred name" optional>
          <input id="p-pref" className="input" autoComplete="off" {...register('preferred_name')} />
        </Field>
        <Field id="p-id" label="SA ID number" optional error={e.id_number?.message} hint="Fills in date of birth and sex">
          <input id="p-id" className="input" inputMode="numeric" autoComplete="off" {...idField} />
        </Field>
        <Field id="p-passport" label="Passport number" optional hint="For patients without an SA ID">
          <input id="p-passport" className="input" autoComplete="off" autoCapitalize="characters" {...register('passport_no')} />
        </Field>
        <div className="row-2">
          <Field id="p-dob" label="Date of birth" optional>
            <input id="p-dob" className="input" type="date" {...register('date_of_birth')} />
          </Field>
          <Field id="p-sex" label="Sex" optional>
            <select id="p-sex" className="input" {...register('sex')}>
              <option value="">Not recorded</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </Field>
        </div>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Contact</legend>
        <div className="row-2">
          <Field id="p-phone" label="Cellphone" error={e.phone?.message}>
            <input id="p-phone" className="input" type="tel" inputMode="tel" autoComplete="off" {...register('phone')} />
          </Field>
          <Field id="p-alt" label="Other phone" optional>
            <input id="p-alt" className="input" type="tel" inputMode="tel" autoComplete="off" {...register('alt_phone')} />
          </Field>
        </div>
        <Field id="p-email" label="Email" optional error={e.email?.message}>
          <input id="p-email" className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" {...register('email')} />
        </Field>
        <Field id="p-address" label="Address" optional>
          <textarea id="p-address" className="input" rows={2} {...register('address')} />
        </Field>
        <Field id="p-town" label="Town" optional>
          <input id="p-town" className="input" autoComplete="off" {...register('town')} />
        </Field>
        <Field id="p-lang" label="Preferred language" optional>
          <input id="p-lang" className="input" autoComplete="off" list="languages" {...register('language')} />
          <datalist id="languages">
            {['English', 'Afrikaans', 'isiZulu', 'isiXhosa', 'Sesotho', 'Setswana', 'Sepedi', 'Xitsonga', 'siSwati', 'Tshivenda', 'isiNdebele'].map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </Field>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Next of kin</legend>
        <Field id="p-nok" label="Name" optional>
          <input id="p-nok" className="input" autoComplete="off" {...register('next_of_kin_name')} />
        </Field>
        <div className="row-2">
          <Field id="p-nok-phone" label="Phone" optional>
            <input id="p-nok-phone" className="input" type="tel" inputMode="tel" autoComplete="off" {...register('next_of_kin_phone')} />
          </Field>
          <Field id="p-nok-rel" label="Relationship" optional>
            <input id="p-nok-rel" className="input" autoComplete="off" {...register('next_of_kin_relationship')} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Payment</legend>
        <div className="row-2">
          <Field id="p-paytype" label="Payment type" optional>
            <select id="p-paytype" className="input" {...register('payment_type')}>
              <option value="">Not recorded</option>
              <option value="medical_aid">Medical aid</option>
              <option value="cash">Cash</option>
              <option value="eft">EFT</option>
            </select>
          </Field>
          <Field id="p-rate" label="Cash rate (R per session)" optional error={e.cash_rate?.message}>
            <input id="p-rate" className="input" inputMode="decimal" autoComplete="off" {...register('cash_rate')} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Referral</legend>
        <Field id="p-referrer" label="Referred by" optional hint="The doctor or practitioner who sent them">
          <ReferrerPicker id="p-referrer" value={watch('referrer_id')} onChange={(v) => setValue('referrer_id', v, { shouldDirty: true })} />
        </Field>
      </fieldset>

      <fieldset className="fieldset card">
        <legend>Admin notes</legend>
        <Field id="p-notes" label="Notes for the front desk" optional hint="Not for clinical information. E.g. “prefers WhatsApp”.">
          <textarea id="p-notes" className="input" rows={2} {...register('admin_notes')} />
        </Field>
      </fieldset>

      {save.isError ? (
        <p className="alert alert-error" role="alert">
          Couldn't save. {/patients_id_number_key/.test(String(save.error?.message)) ? 'Another patient already has this ID number. Search for them instead.' : /patients_file_no_key/.test(String(save.error?.message)) ? 'Another patient already has this file number.' : friendlyError(save.error)}
        </p>
      ) : null}

      <ActionBar>
        <button type="submit" className="btn btn-primary grow" disabled={!online || formState.isSubmitting}>
          {formState.isSubmitting ? 'Saving…' : patient ? 'Save changes' : 'Save patient'}
        </button>
      </ActionBar>
    </form>
  );
}
