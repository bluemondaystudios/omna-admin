import { useNavigate, useParams, useSearchParams } from 'react-router';
import { usePatient, useSaveAppointment } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { patientName } from '../../lib/patientDisplay';
import { PageHeader } from '../../ui/PageHeader';
import { PatientForm } from './PatientForm';

export function NewPatientPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const linkBooking = useSaveAppointment();
  const appointment = params.get('appointment');
  return (
    <div className="page">
      <PageHeader title="New patient" back={appointment ? `/diary?date=${params.get('date') ?? ''}` : '/patients'}
        sub={appointment ? 'Registering a caller who booked: the booking moves to their file.' : 'The file number is given when you save.'} />
      <PatientForm
        prefill={{ first_name: params.get('first') ?? undefined, last_name: params.get('last') ?? undefined, phone: params.get('phone') ?? undefined }}
        onSaved={async (p) => {
          if (appointment) {
            // Move the booking from the caller's name to the new patient file, then back to the diary
            try {
              await linkBooking.mutateAsync({ id: appointment, patient_id: p.id, caller_name: null, caller_phone: null });
              navigate(`/diary?date=${params.get('date') ?? ''}&open=${appointment}`, { replace: true });
              return;
            } catch {
              // The patient is saved either way; the booking can be changed from the diary
            }
          }
          navigate(`/patients/${p.id}`, { replace: true });
        }}
      />
    </div>
  );
}

export function EditPatientPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const q = usePatient(id);
  if (q.isError) return <p className="alert alert-error">Couldn't load this patient. {friendlyError(q.error)}</p>;
  if (!q.data) return <div className="page" aria-busy="true" />;
  return (
    <div className="page">
      <PageHeader title={`Edit ${patientName(q.data)}`} back={`/patients/${q.data.id}`} sub={q.data.file_no} />
      <PatientForm patient={q.data} onSaved={(p) => navigate(`/patients/${p.id}`, { replace: true })} />
    </div>
  );
}
