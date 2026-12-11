import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import { parkingCommand } from '../services/parking';

type Closure = {
  date: string; capturedAt: string; occupied: number; free: number; reserved: number;
  difference: number; occupancy: number; total: string; overnight: string;
};

const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guatemala' });
const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export function ParkingDailyClosures() {
  const [month, setMonth] = useState(() => localDay.format(new Date()).slice(0, 7));
  const [day, setDay] = useState('');
  const [rows, setRows] = useState<Closure[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ month });
    void apiRequest<Closure[]>(`/api/v1/parking/daily-closures?${query}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setRows(result); },
        (error: Error) => { if (!controller.signal.aborted) setLoadError(error.message); });
    return () => controller.abort();
  }, [month, revision]);

  async function closeToday() {
    setBusy(true);
    setActionError('');
    try {
      const close = await parkingCommand<Closure>('parking/daily-closures', {}, crypto.randomUUID());
      setMonth(close.date.slice(0, 7));
      setDay('');
      setLoadError('');
      setRows(null);
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'No se pudo registrar el corte.');
    } finally {
      setBusy(false);
    }
  }

  const visible = rows?.filter(row => !day || new Date(`${row.date}T12:00:00Z`).getUTCDay() === Number(day));
  return <section className="page-panel">
    <div className="table-header">
      <h2>Corte diario</h2>
      <button className="primary-button" disabled={busy} onClick={() => { void closeToday(); }} type="button">{busy ? 'Registrando…' : 'Registrar corte de hoy'}</button>
    </div>
    <div className="form-actions">
      <label className="form-field"><span>Mes</span><input type="month" value={month} onChange={event => {
        if (!event.target.value || event.target.value === month) return;
        setRows(null); setLoadError(''); setMonth(event.target.value);
      }} /></label>
      <label className="form-field"><span>Día de la semana</span><select value={day} onChange={event => setDay(event.target.value)}>
        <option value="">Todos</option>{weekdays.map((name, index) => <option key={name} value={index}>{name}</option>)}
      </select></label>
    </div>
    {actionError && <p role="alert">{actionError}</p>}
    {loadError ? <p role="alert">{loadError}</p> : !visible ? <p role="status">Cargando cortes…</p> :
      visible.length === 0 ? <p>Sin cortes para este período.</p> : <div className="table-scroll"><table className="data-table">
        <thead><tr><th>Fecha</th><th>Ocupados</th><th>Libres</th><th>Reservados libres</th><th>Diferencia</th><th>Ocupación</th><th>Cobrado 00–06</th><th>Cobrado al corte</th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.date}>
          <td><time dateTime={row.capturedAt}>{row.date} · {new Intl.DateTimeFormat('es-GT', { timeStyle: 'short', timeZone: 'America/Guatemala' }).format(new Date(row.capturedAt))}</time></td>
          <td>{row.occupied}</td><td>{row.free}</td><td>{row.reserved}</td><td>{row.difference}</td>
          <td>{row.occupancy}%</td><td>Q {row.overnight}</td><td>Q {row.total}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}
