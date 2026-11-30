import { useState } from 'react';
import { attempt } from '../../lib/attempt';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAddScheme, useSaveMembership, useSchemes } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { useOnline } from '../../lib/useOnline';
import type { Membership } from '../../lib/types';
import { Field } from '../../ui/Field';

const optional = (max = 100) => z.string().trim().max(max).transform((v) => (v === '' ? null : v));

const schema = z
  .object({
    scheme_id: z.string().min(1, 'Choose the medical aid'),
    plan: optional(),
    member_no: z.string().trim().min(1, 'Enter the membership number').max(40),
    dependant_code: optional(5),
    is_main_member: z.boolean(),
    main_member_name: optional(),
    main_member_id_number: optional(20),
    main_member_phone: optional(30),
    valid_from: z.string().transform((v) => (v === '' ? null : v)),
  })
  .refine((v) => v.is_main_member || v.main_member_name, { path: ['main_member_name'], message: "Enter the main member's name" });

type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

export function MembershipForm({ patientId, membership, onSaved }: { patientId: string; membership?: Membership; onSaved: () => void }) {
  const online = useOnline();
  const schemes = useSchemes();
  const addScheme = useAddScheme();
  const save = useSaveMembership();
  const [newScheme, setNewScheme] = useState('');
  const { register, handleSubmit, formState, watch, setValue } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: {
      scheme_id: membership?.scheme_id ?? '',
      plan: membership?.plan ?? '',
      member_no: membership?.member_no ?? '',
      dependant_code: membership?.dependant_code ?? '',
      is_main_member: membership?.is_main_member ?? true,
      main_member_name: membership?.main_member_name ?? '',
      main_member_id_number: membership?.main_member_id_number ?? '',
      main_member_phone: membership?.main_member_phone ?? '',
      valid_from: membership?.valid_from ?? '',
    },
  });
  const e = formState.errors;
  const isMain = watch('is_main_member');
  const schemeId = watch('scheme_id');

  return (
    <form
      className="form"
      noValidate
      onSubmit={handleSubmit(async (values) => {
        const clean = values.is_main_member ? { ...values, main_member_name: null, main_member_id_number: null, main_member_phone: null } : values;
        if (await attempt(() => save.mutateAsync({ id: membership?.id, patient_id: patientId, ...clean }))) onSaved();
      })}
    >
      <Field id="m-scheme" label="Medical aid" error={e.scheme_id?.message}>
        <select id="m-scheme" className="input" {...register('scheme_id')}>
          <option value="">Choose…</option>
          {(schemes.data ?? []).filter((s) => s.active || s.id === schemeId).map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
          <option value="__new">Another medical aid…</option>
        </select>
      </Field>
      {schemeId === '__new' ? (
        <div className="input-with-btn">
          <input className="input" aria-label="Name of the medical aid" placeholder="e.g. Medshield" value={newScheme} onChange={(ev) => setNewScheme(ev.target.value)} />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!newScheme.trim() || addScheme.isPending}
            onClick={async () => {
              await attempt(async () => {
                const s = await addScheme.mutateAsync(newScheme);
                setValue('scheme_id', s.id, { shouldValidate: true });
                setNewScheme('');
              });
            }}
          >
            Add
          </button>
        </div>
      ) : null}
      {addScheme.isError ? <p className="alert alert-error">{friendlyError(addScheme.error)}</p> : null}
      <div className="row-2">
        <Field id="m-no" label="Membership number" error={e.member_no?.message}>
          <input id="m-no" className="input" autoComplete="off" {...register('member_no')} />
        </Field>
        <Field id="m-dep" label="Dependant code" optional hint="00 = main member">
          <input id="m-dep" className="input" inputMode="numeric" autoComplete="off" {...register('dependant_code')} />
        </Field>
      </div>
      <Field id="m-plan" label="Plan or option" optional>
        <input id="m-plan" className="input" autoComplete="off" placeholder="e.g. Classic Saver" {...register('plan')} />
      </Field>
      <label className="check">
        <input type="checkbox" {...register('is_main_member')} /> The patient is the main member
      </label>
      {!isMain ? (
        <>
          <Field id="m-mm" label="Main member's name" error={e.main_member_name?.message}>
            <input id="m-mm" className="input" autoComplete="off" {...register('main_member_name')} />
          </Field>
          <div className="row-2">
            <Field id="m-mm-id" label="Main member's ID" optional>
              <input id="m-mm-id" className="input" inputMode="numeric" autoComplete="off" {...register('main_member_id_number')} />
            </Field>
            <Field id="m-mm-phone" label="Main member's phone" optional>
              <input id="m-mm-phone" className="input" type="tel" inputMode="tel" autoComplete="off" {...register('main_member_phone')} />
            </Field>
          </div>
        </>
      ) : null}
      <Field id="m-from" label="Member since" optional>
        <input id="m-from" className="input" type="date" {...register('valid_from')} />
      </Field>
      {save.isError ? <p className="alert alert-error" role="alert">Couldn't save. {friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || formState.isSubmitting || schemeId === '__new'}>
        {formState.isSubmitting ? 'Saving…' : 'Save medical aid'}
      </button>
    </form>
  );
}
