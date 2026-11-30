import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { codeLabel, normaliseCode, searchCodes, type Icd10Code } from '../lib/icd10';
import { lookupIcd10, searchIcd10, useSettings } from '../lib/api';
import { Icon } from './Icon';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Pick ICD-10 codes. Once the practice has imported the official ICD-10 MIT (Settings), searches the full list;
 * until then, a starter list of common GP codes, plus any correctly formed code typed in.
 */
export function Icd10Picker({ id, value, onChange }: { id: string; value: string[]; onChange: (codes: string[]) => void }) {
  const settings = useSettings();
  const mit = !!settings.data?.icd10_imported_at;
  const [text, setText] = useState('');
  const term = useDebounced(text, 200);
  const remote = useQuery({
    queryKey: ['icd10', 'search', term],
    enabled: mit && term.trim().length > 0,
    staleTime: Infinity,
    queryFn: () => searchIcd10(term),
  });
  const labels = useQuery({
    queryKey: ['icd10', 'labels', [...value].sort().join(',')],
    enabled: mit && value.length > 0,
    staleTime: Infinity,
    queryFn: () => lookupIcd10(value),
  });
  const labelOf = (c: string) => (mit ? labels.data?.find((x) => x.code === c)?.label : codeLabel(c));
  const found: Icd10Code[] = mit ? remote.data ?? [] : searchCodes(text);
  const suggestions = found.filter((c) => !value.includes(c.code));
  const typed = normaliseCode(text);
  const typedKnown = !!typed && found.some((c) => c.code === typed);
  const add = (code: string) => {
    if (!value.includes(code)) onChange([...value, code]);
    setText('');
  };

  return (
    <div className="icd">
      {value.length > 0 ? (
        <ul className="code-chips" aria-label="Chosen codes">
          {value.map((c, i) => (
            <li key={c} className="code-chip" title={labelOf(c)}>
              <strong>{c}</strong>
              {labelOf(c) ? <span className="small"> {labelOf(c)}</span> : mit && labels.isSuccess ? <span className="small text-red"> not in the ICD-10 list</span> : null}
              {i === 0 && value.length > 1 ? <span className="small"> (main)</span> : null}
              <button type="button" className="code-chip-x" aria-label={`Remove ${c}`} onClick={() => onChange(value.filter((v) => v !== c))}>
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        id={id}
        className="input"
        placeholder="Search, e.g. back pain or M54.5"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const first = suggestions[0];
          if (typed && !value.includes(typed) && (!mit || typedKnown)) add(typed);
          else if (first) add(first.code);
        }}
      />
      {text.trim() ? (
        <ul className="code-suggestions card">
          {suggestions.map((c) => (
            <li key={c.code}>
              <button type="button" className="list-row" onClick={() => add(c.code)}>
                <strong className="code">{c.code}</strong>
                <span className="list-main wrap"><span>{c.label}</span></span>
              </button>
            </li>
          ))}
          {!mit && typed && !typedKnown && !value.includes(typed) ? (
            <li>
              <button type="button" className="list-row" onClick={() => add(typed)}>
                <strong className="code">{typed}</strong>
                <span className="list-main wrap"><span className="muted">Use this code (not in the common list: check it against the ICD-10 MIT)</span></span>
              </button>
            </li>
          ) : null}
          {suggestions.length === 0 && (mit ? !remote.isFetching && term === text : !typed) ? (
            <li className="list-row static muted small">{mit ? 'No valid ICD-10 code matches. Try other words, or the code itself.' : 'No common code matches. Type the code itself, e.g. M25.56.'}</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
