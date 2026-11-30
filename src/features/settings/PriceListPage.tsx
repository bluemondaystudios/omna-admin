import { useState } from 'react';
import { useBillingItems, useSaveBillingItem } from '../../lib/api';
import { friendlyError } from '../../lib/supabase';
import { centsToDecimal, formatZAR, parseZAR } from '../../lib/money';
import { attempt } from '../../lib/attempt';
import { useOnline } from '../../lib/useOnline';
import type { BillingItem } from '../../lib/types';
import { useStaff } from '../auth/StaffContext';
import { PageHeader } from '../../ui/PageHeader';
import { Sheet } from '../../ui/Sheet';
import { Field } from '../../ui/Field';
import { MoneyInput } from '../../ui/MoneyInput';
import { EmptyState } from '../../ui/EmptyState';
import { Icon } from '../../ui/Icon';

function ItemForm({ item, onDone }: { item?: BillingItem; onDone: () => void }) {
  const online = useOnline();
  const save = useSaveBillingItem();
  const [description, setDescription] = useState(item?.description ?? '');
  const [tariff, setTariff] = useState(item?.tariff_code ?? '');
  const [nappi, setNappi] = useState(item?.nappi_code ?? '');
  const [price, setPrice] = useState(item ? centsToDecimal(Number(item.unit_price_cents)).replace('.', ',') : '');
  const cents = parseZAR(price);
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!description.trim() || cents === null) return;
      if (await attempt(() => save.mutateAsync({ id: item?.id, description: description.trim(), tariff_code: tariff.trim() || null, nappi_code: nappi.trim() || null, unit_price_cents: cents }))) onDone();
    }}>
      <Field id="pi-desc" label="Description"><input id="pi-desc" className="input" autoFocus={!item} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. GP consultation" /></Field>
      <div className="row-2">
        <Field id="pi-tariff" label="Tariff code" optional><input id="pi-tariff" className="input" value={tariff} onChange={(e) => setTariff(e.target.value)} placeholder="e.g. 0190" /></Field>
        <Field id="pi-price" label="Price" hint="Before VAT, if VAT-registered"><MoneyInput id="pi-price" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
      </div>
      <Field id="pi-nappi" label="NAPPI code" optional hint="For medicines and consumables"><input id="pi-nappi" className="input" inputMode="numeric" value={nappi} onChange={(e) => setNappi(e.target.value)} /></Field>
      {save.isError ? <p className="alert alert-error" role="alert">{friendlyError(save.error)}</p> : null}
      <button type="submit" className="btn btn-primary btn-block" disabled={!online || !description.trim() || cents === null || save.isPending}>Save item</button>
      {item ? (
        <button type="button" className="btn btn-link" disabled={!online || save.isPending} onClick={async () => {
          if (await attempt(() => save.mutateAsync({ id: item.id, active: !item.active }))) onDone();
        }}>{item.active ? 'Hide from new invoices' : 'Show on new invoices again'}</button>
      ) : null}
    </form>
  );
}

export function PriceListPage() {
  const staff = useStaff();
  const isAdmin = !!staff?.is_admin;
  const q = useBillingItems();
  const [editing, setEditing] = useState<BillingItem | 'new' | null>(null);
  return (
    <div className="page">
      <PageHeader title="Price list" back="/more" sub="Your usual items, to fill invoice lines quickly">
        {isAdmin ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing('new')}><Icon name="plus" size={20} /> Add</button> : null}
      </PageHeader>
      {q.isError ? <p className="alert alert-error">{friendlyError(q.error)}</p> : null}
      {q.data && q.data.length === 0 ? (
        <EmptyState icon="invoice" title="No items yet">{isAdmin ? 'Add your consultation and procedure fees with their tariff codes. Prices can still be changed on each invoice.' : 'An admin can add the practice’s usual fees here.'}</EmptyState>
      ) : null}
      {q.data && q.data.length > 0 ? (
        <ul className="list card">
          {q.data.map((it) => (
            <li key={it.id}>
              <button type="button" className="list-row" disabled={!isAdmin} onClick={() => setEditing(it)}>
                <span className="list-main">
                  <strong className={it.active ? '' : 'struck'}>{it.description}</strong>
                  <span className="muted small">{[it.tariff_code && `Code ${it.tariff_code}`, it.nappi_code && `NAPPI ${it.nappi_code}`, !it.active && 'Hidden'].filter(Boolean).join(' · ') || 'No code'}</span>
                </span>
                <span className="amount">{formatZAR(Number(it.unit_price_cents))}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!isAdmin ? <p className="muted small">Only an admin can change the price list.</p> : null}
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add item' : 'Price list item'}>
        {editing !== null ? <ItemForm key={editing === 'new' ? 'new' : editing.id} item={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} /> : null}
      </Sheet>
    </div>
  );
}
