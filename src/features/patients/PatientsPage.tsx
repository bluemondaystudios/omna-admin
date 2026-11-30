import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useArchivedCount, usePatientSearch } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { ageSex, patientName } from '../../lib/patientDisplay';
import { todayISO } from '../../lib/dates';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function PatientsPage() {
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const term = useDebounced(search, 250);
  const q = usePatientSearch(term, { archived });
  const archivedCount = useArchivedCount();
  const today = todayISO();
  const searching = term.trim() !== '';

  return (
    <div className="page">
      <div className="page-head with-back">
        <div className="page-title">
          <h1>{archived ? 'Archived patients' : 'Patients'}</h1>
        </div>
        <Link to="/patients/new" className="btn btn-primary btn-sm">
          <Icon name="plus" size={20} /> New patient
        </Link>
      </div>

      <input
        className="input search"
        type="search"
        placeholder="Name, file no., ID no. or phone"
        aria-label="Search patients"
        autoFocus
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {q.isError ? <p className="alert alert-error">Couldn't load patients. {friendlyError(q.error)}</p> : null}

      {q.data && q.data.length === 0 && !searching && !archived ? (
        <EmptyState icon="users" title="No patients yet">
          Register your first patient with <strong>New patient</strong>. Their file number is given automatically.
        </EmptyState>
      ) : null}

      {q.data && q.data.length === 0 && searching ? <p className="muted center">No patients match “{term.trim()}”.</p> : null}

      {q.data && q.data.length > 0 ? (
        <section className="section" aria-busy={q.isFetching}>
          {!searching ? <h2 className="muted small">{archived ? 'Archived' : 'Recently updated'}</h2> : null}
          <ul className="list card">
            {q.data.map((p) => (
              <li key={p.id}>
                <Link to={`/patients/${p.id}`} className="list-row">
                  <span className="list-main">
                    <strong>{patientName(p)}</strong>
                    <span className="muted small">
                      {[p.file_no, ageSex(p, today), p.phone].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <Icon name="chevron" className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(archivedCount.data ?? 0) > 0 || archived ? (
        <button type="button" className="btn btn-link" onClick={() => setArchived((v) => !v)}>
          {archived ? 'Back to current patients' : `Show archived patients (${archivedCount.data})`}
        </button>
      ) : null}
    </div>
  );
}
