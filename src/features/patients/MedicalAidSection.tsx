import { useState } from 'react';
import { attempt } from '../../lib/attempt';
import { useMemberships, useSaveMembership, useSchemes } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { formatDate, todayISO } from '../../lib/dates';
import type { Membership } from '../../lib/types';
import { Sheet } from '../../ui/Sheet';
import { Icon } from '../../ui/Icon';
import { MembershipForm } from './MembershipForm';

export function isCurrent(m: Pick<Membership, 'valid_to'>, today: string): boolean {
  return !m.valid_to || m.valid_to >= today;
}

export function MedicalAidSection({ patientId }: { patientId: string }) {
  const q = useMemberships(patientId);
  const schemes = useSchemes();
  const save = useSaveMembership();
  const [editing, setEditing] = useState<Membership | 'new' | null>(null);
  const today = todayISO();
  const schemeName = (id: string) => schemes.data?.find((s) => s.id === id)?.name ?? 'Medical aid';
  const current = (q.data ?? []).filter((m) => isCurrent(m, today));
  const past = (q.data ?? []).filter((m) => !isCurrent(m, today));

  return (
    <section className="section">
      <div className="section-head">
        <h2>Medical aid</h2>
        <button type="button" className="btn btn-link" onClick={() => setEditing('new')}>
          + Add
        </button>
      </div>
      {q.isError ? <p className="alert alert-error">Couldn't load medical aid. {friendlyError(q.error)}</p> : null}
      {q.data && current.length === 0 ? (
        <div className="card list-row static">
          <span className="list-icon"><Icon name="cash" /></span>
          <span className="list-main wrap">
            <strong>Cash patient</strong>
            <span className="muted small">No current medical aid. Add one if they're a member.</span>
          </span>
        </div>
      ) : null}
      {current.length > 0 ? (
        <ul className="list card">
          {current.map((m) => (
            <li key={m.id}>
              <button type="button" className="list-row" onClick={() => setEditing(m)}>
                <span className="list-icon"><Icon name="shield" /></span>
                <span className="list-main wrap">
                  <strong>{schemeName(m.scheme_id)}{m.plan ? ` · ${m.plan}` : ''}</strong>
                  <span className="muted small">
                    No. {m.member_no}
                    {m.dependant_code ? ` · Dep. ${m.dependant_code}` : ''}
                    {m.is_main_member ? ' · Main member' : ` · Main member: ${m.main_member_name}`}
                  </span>
                </span>
                <Icon name="chevron" className="muted" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {past.length > 0 ? (
        <details>
          <summary className="muted small">Previous medical aids ({past.length})</summary>
          <ul className="list card" style={{ marginTop: 8 }}>
            {past.map((m) => (
              <li key={m.id} className="list-row static">
                <span className="list-main">
                  <span>{schemeName(m.scheme_id)} · No. {m.member_no}</span>
                  <span className="muted small">Ended {formatDate(m.valid_to!)}</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add medical aid' : 'Medical aid'}>
        {editing !== null ? (
          <>
            <MembershipForm patientId={patientId} membership={editing === 'new' ? undefined : editing} onSaved={() => setEditing(null)} />
            {editing !== 'new' ? (
              <button
                type="button"
                className="btn btn-link btn-danger-text"
                disabled={save.isPending}
                onClick={async () => {
                  if (!window.confirm('End this medical aid from today? It stays on record under previous medical aids.')) return;
                  if (await attempt(() => save.mutateAsync({ id: editing.id, patient_id: patientId, valid_to: today }))) setEditing(null);
                }}
              >
                Medical aid ended? Mark it as ended
              </button>
            ) : null}
            {save.isError ? <p className="alert alert-error">{friendlyError(save.error)}</p> : null}
          </>
        ) : null}
      </Sheet>
    </section>
  );
}
