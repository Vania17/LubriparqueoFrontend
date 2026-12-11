import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getParkingShift, listParkingTariffs, listUnpaidParkingSessions, parkingCommand,
  type ParkingSession, type ParkingShift, type ParkingSpace, type ParkingTariff,
} from '../services/parking';

export function ParkingOperations({ sessions, spaces, refresh }: {
  sessions: ParkingSession[]; spaces: ParkingSpace[]; refresh: () => void;
}) {
  const [shift, setShift] = useState<ParkingShift | null>(null);
  const [tariffs, setTariffs] = useState<ParkingTariff[]>([]);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [quote, setQuote] = useState<{ id: string; agreedAmount: string; totalAmount: string } | null>(null);
  const [closed, setClosed] = useState<ParkingSession | null>(null);
  const [unpaid, setUnpaid] = useState<ParkingSession[]>([]);
  const retry = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([getParkingShift(controller.signal), listParkingTariffs(controller.signal)])
      .then(([current, catalog]) => {
        setShift(current);
        setTariffs(catalog.items.filter(item => item.isActive && item.chargeMode !== 'MONTHLY'));
        setReady(true);
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!shift) return;
    const controller = new AbortController();
    void listUnpaidParkingSessions(controller.signal).then(result => {
      if (!controller.signal.aborted) setUnpaid(result.items);
    }, (failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [shift, closed, attempt]);

  async function run<T>(path: string, body: object, complete: (result: T) => void) {
    if (busy) return;
    const signature = JSON.stringify([path, body]);
    if (retry.current?.signature !== signature) retry.current = { signature, key: crypto.randomUUID() };
    setBusy(true);
    setMessage('');
    setError('');
    try {
      complete(await parkingCommand<T>(path, body, retry.current.key));
      retry.current = null;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo completar la operación.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, action: (data: FormData) => void) {
    event.preventDefault();
    action(new FormData(event.currentTarget));
  }

  const available = spaces.filter(space => space.spaceMode !== 'MONTHLY' &&
    (space.status === 'AVAILABLE' || (space.spaceMode === 'MIXED' && space.status === 'RESERVED')) &&
    !sessions.some(session => session.parkingSpaceId === space.id));

  return <section className="page-panel payment-form">
    <h2>Operación de parqueo</h2>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!ready && (error ? <button className="ghost-button" type="button" onClick={() => { setError(''); setAttempt(attempt + 1); }}>Reintentar</button> : <p role="status">Cargando turno y tarifas…</p>)}
    {ready && <form key={shift?.id ?? 'new'} onSubmit={event => submit(event, data => {
      const cash = String(data.get('cash'));
      void run<ParkingShift>(shift ? `operational-shifts/${shift.id}/close` : 'operational-shifts/open',
        shift ? { closingCash: cash } : { openingCash: cash },
        result => { setShift(shift ? null : result); setMessage(shift ? 'Turno cerrado.' : 'Turno abierto.'); });
    })}>
      <label className="form-field"><span>{shift ? 'Efectivo al cierre' : 'Efectivo inicial'}</span><input name="cash" type="number" min="0" step="0.01" required /></label>
      <button className="primary-button" disabled={busy || !!closed || !!quote}>{shift ? 'Cerrar turno' : 'Abrir turno'}</button>
    </form>}
    {shift && <form onSubmit={event => {
      const form = event.currentTarget;
      submit(event, data => {
        const spaceId = data.get('space');
        const reserved = available.some(space => space.id === spaceId && space.status === 'RESERVED');
        if (reserved && !data.has('reservedSpaceAuthorized')) {
          setError('Confirma que el titular está ausente y que el uso temporal está autorizado.');
          return;
        }
        void run<ParkingSession>('parking-sessions', {
          plate: String(data.get('plate')).trim(), vehicleType: data.get('type'),
          tariffProfileId: data.get('tariff'), ...(spaceId ? { parkingSpaceId: spaceId } : {}),
          ...(reserved ? { reservedSpaceAuthorized: true } : {}),
        }, () => { form.reset(); setMessage('Entrada registrada.'); refresh(); });
      });
    }}>
      <h3>Registrar entrada</h3>
      <div className="payment-fields-grid">
        <label className="form-field"><span>Placa</span><input name="plate" maxLength={30} required /></label>
        <label className="form-field"><span>Tipo de vehículo</span><select name="type"><option value="CAR">Automóvil</option><option value="TRUCK">Camión</option><option value="MOTORCYCLE">Motocicleta</option><option value="OTHER">Otro</option></select></label>
        <label className="form-field"><span>Tarifa</span><select name="tariff" required defaultValue=""><option value="" disabled>Seleccionar tarifa</option>{tariffs.map(tariff => <option key={tariff.id} value={tariff.id}>{tariff.name}</option>)}</select></label>
        <label className="form-field"><span>Espacio</span><select name="space"><option value="">Sin asignar</option>{available.map(space => <option key={space.id} value={space.id}>{space.code}{space.status === 'RESERVED' ? ' · Reservado' : ''}</option>)}</select></label>
      </div>
      {available.some(space => space.status === 'RESERVED') && <label>
        <input name="reservedSpaceAuthorized" type="checkbox" /> El titular está ausente y autorizo el uso temporal del espacio reservado
      </label>}
      <button className="primary-button" disabled={busy || !tariffs.length}>Registrar entrada</button>
    </form>}
    {shift && sessions.length > 0 && !quote && !closed && <form onSubmit={event => submit(event, data => {
      const id = String(data.get('session'));
      const agreedAmount = String(data.get('agreedAmount'));
      void run<{ totalAmount: string }>(`parking-sessions/${id}/close-preview`,
        agreedAmount ? { agreedAmount } : {}, result => setQuote({ id, agreedAmount, totalAmount: result.totalAmount }));
    })}>
      <h3>Registrar salida</h3>
      <label className="form-field"><span>Ticket</span><select name="session" required>{sessions.map(session => <option key={session.id} value={session.id}>#{session.ticketNumber}</option>)}</select></label>
      <label className="form-field"><span>Monto acordado (si aplica)</span><input name="agreedAmount" type="number" min="0" step="0.01" /></label>
      <button className="primary-button" disabled={busy}>Calcular salida</button>
    </form>}
    {quote && <div className="form-actions">
      <strong>Total estimado Q {quote.totalAmount}</strong>
      <button className="primary-button" disabled={busy} type="button" onClick={() => {
        void run<ParkingSession>(`parking-sessions/${quote.id}/close`,
          quote.agreedAmount ? { agreedAmount: quote.agreedAmount } : {}, result => {
            setQuote(null);
            if (Number(result.totalAmount) > 0) setClosed(result);
            setMessage('Salida registrada.');
            refresh();
          });
      }}>Confirmar salida</button>
      <button className="ghost-button" disabled={busy} type="button" onClick={() => setQuote(null)}>Volver</button>
    </div>}
    {shift && !closed && !quote && unpaid.length > 0 && <form onSubmit={event => submit(event, data => {
      setClosed(unpaid.find(item => item.id === data.get('unpaid')) ?? null);
    })}>
      <h3>Cobros pendientes</h3>
      <label className="form-field"><span>Ticket pendiente</span><select name="unpaid">{unpaid.map(item =>
        <option key={item.id} value={item.id}>#{item.ticketNumber} · Q {item.balance}</option>)}</select></label>
      <button className="ghost-button" disabled={busy}>Retomar cobro</button>
    </form>}
    {closed && <form onSubmit={event => submit(event, data => {
      void run(`parking-sessions/${closed.id}/payments`, {
        amount: closed.balance ?? closed.totalAmount, paymentMethod: data.get('method'),
      }, () => { setClosed(null); setMessage('Cobro registrado.'); });
    })}>
      <h3>Cobrar ticket #{closed.ticketNumber}</h3>
      <p>Pendiente Q {closed.balance ?? closed.totalAmount}</p>
      <label className="form-field"><span>Método de pago</span><select name="method"><option value="CASH">Efectivo</option><option value="BANK_TRANSFER">Transferencia</option><option value="CARD">Tarjeta</option><option value="OTHER">Otro</option></select></label>
      <button className="primary-button" disabled={busy}>Confirmar cobro</button>
    </form>}
  </section>;
}
