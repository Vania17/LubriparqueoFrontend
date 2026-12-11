import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../services/api';

const labels = {
  CASH: 'Caja', BANK: 'Banco', RECEIVABLES: 'Cuentas por cobrar',
  ASSETS: 'Bienes', DEBT: 'Deudas', CAPITAL: 'Capital', INCOME: 'Ingresos', EXPENSE: 'Gastos',
  CUSTOMER_CREDIT: 'Anticipos de clientes',
};
type Account = keyof typeof labels;
type Report = {
  closed: boolean;
  needsReview?: boolean;
  reconciliation?: { counted: string; difference: string };
  entries: { id: string; date: string; description: string; debit: Account; credit: Account; amount: string; reversalOf?: string }[];
  balances: Record<Account, string>;
  flow: { opening: string; incoming: string; outgoing: string; closing: string };
  results: { income: string; expense: string; net: string };
};
const money = new Intl.NumberFormat('es-GT', { style: 'currency', currency: 'GTQ' });
const format = (value: string | number) => money.format(Number(value));

export function AccountingLedger({ canPost }: { canPost: boolean }) {
  const [month, setMonth] = useState(() => new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit',
  }).format(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [view, setView] = useState('Movimientos');
  const [failure, setFailure] = useState('');
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [reversal, setReversal] = useState<Report['entries'][number] | null>(null);
  const retry = useRef<{ signature: string; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<Report>(`/api/v1/accounting?month=${month}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setReport(data); },
        (error: Error) => { if (!controller.signal.aborted) setFailure(error.message); });
    return () => controller.abort();
  }, [month, revision]);

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const data = {
      ...Object.fromEntries(fields),
      date: String(fields.get('date')),
      ...(reversal ? { debit: reversal.credit, credit: reversal.debit, amount: reversal.amount, reversalOf: reversal.id } : {}),
    };
    const signature = JSON.stringify(data);
    if (retry.current?.signature !== signature) retry.current = { signature, id: crypto.randomUUID() };
    setSaving(true);
    setFailure('');
    try {
      await apiRequest('/api/v1/accounting/entries', {
        method: 'POST', body: JSON.stringify({ ...data, id: retry.current.id }),
      });
      retry.current = null;
      setReversal(null);
      form.reset();
      setMonth(String(data.date).slice(0, 7));
      setRevision(value => value + 1);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'No se pudo registrar el asiento.');
    } finally { setSaving(false); }
  }

  function accountField(name: string, label: string) {
    return <label className="form-field"><span>{label}</span><select name={name} required defaultValue="">
      <option value="" disabled>Seleccionar cuenta</option>
      {Object.entries(labels).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
    </select></label>;
  }

  function downloadReport() {
    if (!report) return;
    const content = JSON.stringify({ period: month, exportedAt: new Date().toISOString(), ...report }, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `contabilidad-${month}-${report.closed ? 'cerrado' : 'abierto'}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="page-panel payment-form">
    <div className="table-header"><h2>Libro administrativo</h2>
      <label className="form-field"><span>Período</span><input type="month" value={month} onChange={event => {
        if (!event.target.value) return;
        setReport(null); setFailure(''); setMonth(event.target.value);
      }} /></label>
    </div>
    <div className="form-actions" role="tablist" aria-label="Informes contables">
      {['Movimientos', 'Flujo de caja', 'Balance general', 'Estado de resultados'].map(tab =>
        <button className={view === tab ? 'primary-button' : 'ghost-button'} key={tab}
          role="tab" aria-selected={view === tab} onClick={() => setView(tab)} type="button">{tab}</button>)}
    </div>
    {failure && <p role="alert">{failure}</p>}
    {!report && !failure && <p role="status">Cargando libro...</p>}
    {report && <p role="status">Período {report.closed ? 'cerrado' : 'abierto'}</p>}
    {report && <button className="ghost-button" type="button" onClick={downloadReport}>Descargar informe</button>}
    {report?.needsReview && <p role="alert">Hay movimientos posteriores pendientes de revisión.</p>}
    {report?.reconciliation && <p>Efectivo contado {format(report.reconciliation.counted)} · Diferencia {format(report.reconciliation.difference)}</p>}
    {report && canPost && view === 'Movimientos' && <form className="form-actions" onSubmit={event => {
      event.preventDefault();
      if (saving) return;
      const form = event.currentTarget;
      const fields = new FormData(form);
      const reason = fields.get('reason');
      setSaving(true);
      setFailure('');
      void apiRequest('/api/v1/accounting/period', {
        method: 'POST', body: JSON.stringify({ month, closed: !report.closed, reason, countedCash: fields.get('countedCash') }),
      }).then(() => { form.reset(); setRevision(value => value + 1); },
        (error: Error) => setFailure(error.message)).finally(() => setSaving(false));
    }}>
      <label className="form-field"><span>{report.closed ? 'Motivo de la reapertura' : 'Motivo del cierre'}</span>
        <input name="reason" maxLength={500} required /></label>
      {!report.closed && <label className="form-field"><span>Efectivo contado (Q)</span>
        <input name="countedCash" type="number" min="0" step="0.01" required /></label>}
      <button className="ghost-button" disabled={saving}>{report.closed ? 'Reabrir período' : 'Cerrar período'}</button>
    </form>}
    {view === 'Movimientos' && canPost && report && (!report.closed || reversal) && <form className="payment-form" onSubmit={record}>
      <h3>{reversal ? 'Reversar asiento' : 'Nuevo asiento'}</h3>
      {reversal && <p>{reversal.description} · {format(reversal.amount)} <button className="ghost-button" type="button" disabled={saving} onClick={() => setReversal(null)}>Cancelar reverso</button></p>}
      <div className="payment-fields-grid">
        <label className="form-field"><span>Fecha del asiento</span><input name="date" type="date" required /></label>
        <label className="form-field"><span>Concepto del asiento</span><input name="description" maxLength={500} required /></label>
        {!reversal && <>{accountField('debit', 'Debe')}{accountField('credit', 'Haber')}
        <label className="form-field"><span>Importe (Q)</span><input name="amount" type="number" min="0.01" step="0.01" required /></label></>}
      </div>
      <button disabled={saving} className="primary-button">Registrar asiento</button>
    </form>}
    {report && view === 'Movimientos' && (report.entries.length ? <div className="table-scroll"><table className="data-table">
      <thead><tr><th>Fecha</th><th>Concepto</th><th>Debe</th><th>Haber</th><th>Importe</th>{canPost && <th>Acciones</th>}</tr></thead>
      <tbody>{report.entries.map(entry => <tr key={entry.id}><td>{entry.date}</td><td>{entry.description}</td>
        <td>{labels[entry.debit]}</td><td>{labels[entry.credit]}</td><td>{format(entry.amount)}</td>
        {canPost && <td>{!entry.id.includes(':') && !entry.reversalOf && !report.entries.some(item => item.reversalOf === entry.id) &&
          <button className="ghost-button" disabled={saving} type="button" onClick={() => setReversal(entry)}>Reversar</button>}</td>}</tr>)}</tbody>
    </table></div> : <p>Sin asientos en el período.</p>)}
    {report && view === 'Flujo de caja' && <dl>
      <dt>Saldo inicial</dt><dd>{format(report.flow.opening)}</dd><dt>Entradas</dt><dd>{format(report.flow.incoming)}</dd>
      <dt>Salidas</dt><dd>{format(report.flow.outgoing)}</dd><dt>Saldo final</dt><dd>{format(report.flow.closing)}</dd>
    </dl>}
    {report && view === 'Balance general' && <dl>
      {(['CASH', 'BANK', 'RECEIVABLES', 'ASSETS', 'DEBT', 'CUSTOMER_CREDIT', 'CAPITAL'] as const).map(account =>
        <div key={account}><dt>{labels[account]}</dt><dd>{format(['DEBT', 'CAPITAL', 'CUSTOMER_CREDIT'].includes(account) ? -Number(report.balances[account]) : report.balances[account])}</dd></div>)}
      <dt>Resultados acumulados</dt><dd>{format(-Number(report.balances.INCOME) - Number(report.balances.EXPENSE))}</dd>
    </dl>}
    {report && view === 'Estado de resultados' && <dl>
      <dt>Ingresos</dt><dd>{format(report.results.income)}</dd><dt>Gastos</dt><dd>{format(report.results.expense)}</dd>
      <dt>Resultado neto</dt><dd>{format(report.results.net)}</dd>
    </dl>}
  </section>;
}
