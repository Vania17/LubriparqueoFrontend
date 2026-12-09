import { useState, type FormEvent } from 'react';
import { apiRequest } from '../services/api';
import { previewPayment, registerPayment, type PaymentPreview } from '../services/billing';

export function CrossCollection() {
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [prepared, setPrepared] = useState<{ customerId: string; name: string; preview: PaymentPreview; key: string } | null>(null);
  const input = { totalAmount: amount, paymentMethod: 'CASH' as const, crossCollection: true as const, selectedObligationIds: [] };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage('');
    try {
      if (prepared) {
        await registerPayment(prepared.customerId, input, prepared.key);
        setPrepared(null);
        setAmount('');
        setReference('');
        setMessage('Cobro cruzado registrado.');
      } else {
        const target = await apiRequest<{ customerId: string; customerName: string }>(
          `/api/v1/billing/cross-collection/${encodeURIComponent(reference.trim())}`,
        );
        const preview = await previewPayment(target.customerId, input);
        setPrepared({ customerId: target.customerId, name: target.customerName, preview, key: crypto.randomUUID() });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo completar el cobro.');
    } finally {
      setPending(false);
    }
  }

  return <form className="page-panel payment-form" onSubmit={submit}>
    <h2>Cobro cruzado en efectivo</h2>
    <label className="form-field"><span>Referencia del inquilino</span>
      <input disabled={pending || !!prepared} maxLength={160} onChange={event => setReference(event.target.value)} placeholder="Nombre exacto o referencia" required value={reference} />
    </label>
    <label className="form-field"><span>Monto</span>
      <input disabled={pending || !!prepared} min="0.01" onChange={event => setAmount(event.target.value)} required step="0.01" type="number" value={amount} />
    </label>
    {prepared && <div>
      <strong>{prepared.name}</strong>
      <p>Aplicado a mensualidades Q {prepared.preview.totalApplied}</p>
      <p>Saldo a favor Q {prepared.preview.unappliedAmount}</p>
    </div>}
    {message && <p role="status">{message}</p>}
    <div className="form-actions">
      <button className="primary-button" disabled={pending} type="submit">{prepared ? 'Confirmar cobro' : 'Previsualizar cobro'}</button>
      {prepared && <button className="ghost-button" disabled={pending} onClick={() => setPrepared(null)} type="button">Volver</button>}
    </div>
  </form>;
}
