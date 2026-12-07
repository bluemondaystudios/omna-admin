import { FundingSection } from '../funding/FundingSection';
import { Link, useNavigate, useParams } from 'react-router';
import { useAccounting, usePatient, useReferrers, useSavePatient } from '../../lib/api';
import { referrerLabel } from '../referrals/ReferrersPage';
import { friendlyError } from '../../lib/supabase';
import { ageSex, patientName } from '../../lib/patientDisplay';
import { formatDate, todayISO } from '../../lib/dates';
import { toWhatsAppNumber } from '../../lib/phone';
import { canSeeClinical } from '../../lib/roles';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Icon } from '../../ui/Icon';
import { MedicalAidSection } from './MedicalAidSection';
import { DocumentsSection } from './DocumentsSection';
import { VisitsSection } from '../clinical/VisitsSection';
import { AccountSection } from './AccountSection';
import { PatientAppointments } from '../diary/PatientAppointments';
import { CasesSection } from '../cases/CasesSection';
import { PAYMENT_LABEL } from '../../lib/cases';
import { formatZAR } from '../../lib/money';

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd className="pre">{value}</dd>
    </div>
  );
}

export function PatientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const staff = useStaff();
  const q = usePatient(id);
  const save = useSavePatient();
  const referrers = useReferrers();
  const accounting = useAccounting();
  if (q.isError) return <p className="alert alert-error">Couldn't load this patient. {friendlyError(q.error)}</p>;
  if (!q.data) return <div className="page" aria-busy="true" />;
  const p = q.data;
  const wa = p.phone ? toWhatsAppNumber(p.phone) : null;

  return (
    <div className="page">
      <PageHeader title={patientName(p)} back="/patients" sub={[p.file_no, ageSex(p, todayISO())].filter(Boolean).join(' · ')}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`/patients/${p.id}/edit`)}>Edit</button>
      </PageHeader>

      {p.archived ? <p className="alert alert-warn">This patient is archived. Their records are kept.</p> : null}

      {p.phone || p.email ? (
        <div className="contact-actions">
          {p.phone ? <a className="btn btn-secondary btn-sm" href={`tel:${p.phone.replace(/\s/g, '')}`}><Icon name="phone" size={18} /> Call</a> : null}
          {wa ? <a className="btn btn-secondary btn-sm" href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer"><Icon name="chat" size={18} /> WhatsApp</a> : null}
          {p.email ? <a className="btn btn-secondary btn-sm" href={`mailto:${p.email}`}><Icon name="mail" size={18} /> Email</a> : null}
        </div>
      ) : null}

      <CasesSection patientId={p.id} />

      <MedicalAidSection patientId={p.id} />

      <FundingSection patientId={p.id} />

      {canSeeClinical(staff) ? (
        <Link to={`/patients/${p.id}/clinical`} className="card list-row">
          <span className="list-icon"><Icon name="shield" /></span>
          <span className="list-main wrap">
            <strong>Open clinical record</strong>
            <span className="muted small">Allergies, summary, notes and addenda. Opening it is logged.</span>
          </span>
          <Icon name="chevron" className="muted" />
        </Link>
      ) : null}

      <PatientAppointments patientId={p.id} />

      <VisitsSection patientId={p.id} />

      {accounting ? <AccountSection patientId={p.id} /> : null}

      <DocumentsSection patientId={p.id} />

      <section className="section">
        <h2>Details</h2>
        <dl className="details card">
          <Row label="ID number" value={p.id_number} />
          <Row label="Passport" value={p.passport_no} />
          <Row label="Born" value={p.date_of_birth ? formatDate(p.date_of_birth) : null} />
          <Row label="Cellphone" value={p.phone} />
          <Row label="Other phone" value={p.alt_phone} />
          <Row label="Email" value={p.email} />
          <Row label="Address" value={p.address} />
          <Row label="Town" value={p.town} />
          <Row label="Payment type" value={p.payment_type ? PAYMENT_LABEL[p.payment_type] : null} />
          <Row label="Cash rate" value={p.cash_rate_cents == null ? null : `${formatZAR(p.cash_rate_cents)} per session`} />
          <Row label="Language" value={p.language} />
          <Row label="Next of kin" value={[p.next_of_kin_name, p.next_of_kin_relationship && `(${p.next_of_kin_relationship})`, p.next_of_kin_phone].filter(Boolean).join(' ') || null} />
          <Row label="Referred by" value={(() => { const r = referrers.data?.find((x) => x.id === p.referrer_id); return r ? referrerLabel(r) : null; })()} />
          <Row label="Admin notes" value={p.admin_notes} />
          <Row label="Registered" value={formatDate(p.created_at.slice(0, 10))} />
        </dl>
      </section>

      {staff?.is_admin ? (
        <Link className="btn btn-link" to={`/access-log?patient=${p.id}`}>Who opened this patient's clinical information?</Link>
      ) : null}
      {save.isError ? <p className="alert alert-error">{friendlyError(save.error)}</p> : null}
      <button
        type="button"
        className="btn btn-link"
        disabled={save.isPending}
        onClick={() => {
          const msg = p.archived ? 'Bring this patient back to the current list?' : 'Archive this patient? They leave the patient list, but every record is kept and you can bring them back.';
          if (window.confirm(msg)) save.mutate({ id: p.id, archived: !p.archived });
        }}
      >
        {p.archived ? 'Restore patient' : 'Archive patient'}
      </button>
    </div>
  );
}
