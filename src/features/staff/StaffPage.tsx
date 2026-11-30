import { DISCIPLINES, disciplineLabel, signatureTitle } from '../../lib/disciplines';
import { useState } from 'react';
import { attempt } from '../../lib/attempt';
import { useAddStaff, useStaffList, useUpdateStaff } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { roleLabel, type StaffRole } from '../../lib/roles';
import { useOnline } from '../../lib/useOnline';
import type { StaffMember } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/Icon';

function RoleFields({ role, setRole, isAdmin, setIsAdmin, disabled }: { role: StaffRole; setRole: (r: StaffRole) => void; isAdmin: boolean; setIsAdmin: (v: boolean) => void; disabled?: boolean }) {
  return (
    <>
      <fieldset className="fieldset" style={{ padding: 0 }} disabled={disabled}>
        <legend className="label">Role</legend>
        <label className="check"><input type="radio" name="role" checked={role === 'clinician'} onChange={() => setRole('clinician')} /> Clinician (therapist, doctor or nurse): sees clinical notes</label>
        <label className="check"><input type="radio" name="role" checked={role === 'reception'} onChange={() => setRole('reception')} /> Reception: patients, bookings and billing; no clinical notes</label>
      </fieldset>
      <label className="check"><input type="checkbox" checked={isAdmin} disabled={disabled} onChange={(e) => setIsAdmin(e.target.checked)} /> Admin: can change settings and staff, and read the logs</label>
    </>
  );
}

function DisciplineFields({ id, discipline, setDiscipline, jobTitle, setJobTitle }: { id: string; discipline: string; setDiscipline: (v: string) => void; jobTitle: string; setJobTitle: (v: string) => void }) {
  return (
    <>
      <Field id={`${id}-disc`} label="Discipline">
        <select id={`${id}-disc`} className="input" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
          <option value="">Not set</option>
          {DISCIPLINES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </Field>
      <Field id={`${id}-title`} label="Title on letters" optional hint={`Leave empty for “${signatureTitle(null, discipline)}”`}>
        <input id={`${id}-title`} className="input" autoComplete="off" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
      </Field>
    </>
  );
}

function AddStaffForm({ onDone }: { onDone: () => void }) {
  const online = useOnline();
  const add = useAddStaff();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('reception');
  const [isAdmin, setIsAdmin] = useState(false);
  const [hpcsa, setHpcsa] = useState('');
  const [discipline, setDiscipline] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (await attempt(() => add.mutateAsync({ email: email.trim(), display_name: name.trim(), role, is_admin: isAdmin, hpcsa_no: hpcsa.trim() || null, discipline: discipline || null, job_title: jobTitle.trim() || null }))) onDone();
    }}>
      <p className="muted small">First create their login in Supabase (Authentication → Users → Add user). Then add them here with the same email.</p>
      <Field id="st-email" label="Login email"><input id="st-email" className="input" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field id="st-name" label="Name as shown in the app"><input id="st-name" className="input" placeholder="e.g. Sr N. Dube" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <RoleFields role={role} setRole={setRole} isAdmin={isAdmin} setIsAdmin={setIsAdmin} />
      {role === 'clinician' ? (
        <>
          <DisciplineFields id="st" discipline={discipline} setDiscipline={setDiscipline} jobTitle={jobTitle} setJobTitle={setJobTitle} />
          <Field id="st-hpcsa" label="HPCSA / SANC number" optional><input id="st-hpcsa" className="input" value={hpcsa} onChange={(e) => setHpcsa(e.target.value)} /></Field>
        </>
      ) : null}
      {add.isError ? <p className="alert alert-error" role="alert">{friendlyError(add.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || add.isPending || !email.trim() || !name.trim()}>
        {add.isPending ? 'Adding…' : 'Give access'}
      </button>
    </form>
  );
}

function EditStaffForm({ member, onDone }: { member: StaffMember; onDone: () => void }) {
  const online = useOnline();
  const update = useUpdateStaff();
  const [name, setName] = useState(member.display_name);
  const [role, setRole] = useState<StaffRole>(member.role);
  const [isAdmin, setIsAdmin] = useState(member.is_admin);
  const [hpcsa, setHpcsa] = useState(member.hpcsa_no ?? '');
  const [discipline, setDiscipline] = useState(member.discipline ?? '');
  const [jobTitle, setJobTitle] = useState(member.job_title ?? '');
  const self = member.is_me;
  const save = async (extra: Partial<StaffMember> = {}) => {
    const access = self ? {} : { role, is_admin: isAdmin };
    if (await attempt(() => update.mutateAsync({ user_id: member.user_id, display_name: name.trim(), hpcsa_no: hpcsa.trim() || null, discipline: discipline || null, job_title: jobTitle.trim() || null, ...access, ...extra }))) onDone();
  };
  return (
    <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {member.email ? <p className="muted small">Signs in as {member.email}</p> : null}
      <Field id="se-name" label="Name"><input id="se-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <RoleFields role={role} setRole={setRole} isAdmin={isAdmin} setIsAdmin={setIsAdmin} disabled={self} />
      {self ? <p className="muted small">You can't change your own access. Another admin can.</p> : null}
      {role === 'clinician' ? (
        <>
          <DisciplineFields id="se" discipline={discipline} setDiscipline={setDiscipline} jobTitle={jobTitle} setJobTitle={setJobTitle} />
          <Field id="se-hpcsa" label="HPCSA / SANC number" optional><input id="se-hpcsa" className="input" value={hpcsa} onChange={(e) => setHpcsa(e.target.value)} /></Field>
        </>
      ) : null}
      {update.isError ? <p className="alert alert-error" role="alert">{friendlyError(update.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || update.isPending || !name.trim()}>Save</button>
      {!self ? (
        <button type="button" className={`btn btn-link${member.active ? ' btn-danger-text' : ''}`} disabled={!online || update.isPending}
          onClick={() => {
            const msg = member.active
              ? `Remove ${member.display_name}'s access? They can't sign in to the records any more. Everything they did stays on record.`
              : `Give ${member.display_name} access again?`;
            if (window.confirm(msg)) void save({ active: !member.active });
          }}>
          {member.active ? 'Remove access' : 'Restore access'}
        </button>
      ) : null}
    </form>
  );
}

export function StaffPage() {
  const me = useStaff();
  const q = useStaffList();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const isAdmin = !!me?.is_admin;

  return (
    <div className="page">
      <PageHeader title="Staff" back="/more" sub="Who can sign in to the records">
        {isAdmin ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><Icon name="plus" size={20} /> Add</button>
        ) : null}
      </PageHeader>
      {q.isError ? <p className="alert alert-error">Couldn't load staff. {friendlyError(q.error)}</p> : null}
      {q.data ? (
        <ul className="list card">
          {q.data.map((s) => (
            <li key={s.user_id}>
              <button type="button" className="list-row" disabled={!isAdmin} onClick={() => setEditing(s)}>
                <span className="list-icon"><Icon name={s.role === 'clinician' ? 'shield' : 'person'} /></span>
                <span className="list-main">
                  <strong className={s.active ? '' : 'struck'}>{s.display_name}{s.is_me ? <span className="staff-me"> (you)</span> : null}</strong>
                  <span className="muted small">{s.active ? [disciplineLabel(s.discipline), roleLabel(s)].filter(Boolean).join(' · ') : 'No access'}{s.email ? ` · ${s.email}` : ''}</span>
                </span>
                {isAdmin ? <Icon name="chevron" className="muted" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!isAdmin ? <p className="muted small">Only an admin can add staff or change access.</p> : null}

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add staff">
        {adding ? <AddStaffForm onDone={() => setAdding(false)} /> : null}
      </Sheet>
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing?.display_name ?? 'Staff'}>
        {editing ? <EditStaffForm key={editing.user_id} member={editing} onDone={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  );
}
