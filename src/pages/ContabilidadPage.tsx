import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../services/api';
import { useAuth } from '../auth/context';
import { ViewState } from '../components/ViewState';
import { AccountingLedger } from '../components/AccountingLedger';

type Expense = {
  id: string; occurredOn: string; description: string; category: string | null;
  totalAmount: string; status: string;
};
type ExpensePage = { items: Expense[]; pagination?: { totalPages: number }; totalPages?: number };
const statuses: Record<string, string> = {
  DRAFT: 'Borrador', PENDING_APPROVAL: 'Por aprobar', APPROVED: 'Aprobado', PAID: 'Pagado', VOIDED: 'Anulado',
};
const money = new Intl.NumberFormat('es-GT', { style: 'currency', currency: 'GTQ' });

export function ContabilidadPage() {
  const { session } = useAuth();
  const canCreate = session?.user.role === 'gerente';
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ExpensePage | null>(null);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const retry = useRef<{ body: string; key: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (status) query.set('status', status);
    void apiRequest<ExpensePage>(`/api/v1/expenses?${query}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult(data); },
        (error: Error) => { if (!controller.signal.aborted) setLoadError(error.message); });
    return () => controller.abort();
  }, [page, status, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const description = String(fields.get('description')).trim();
    if (!description) { setFormError('Ingresa un concepto.'); return; }
    const body = JSON.stringify({
      description, occurredOn: fields.get('date'), totalAmount: fields.get('amount'),
      category: String(fields.get('category')).trim() || null,
    });
    if (retry.current?.body !== body) retry.current = { body, key: crypto.randomUUID() };
    setSaving(true);
    setFormError('');
    try {
      await apiRequest('/api/v1/expenses', {
        method: 'POST', body,
        headers: { 'Idempotency-Key': retry.current.key, 'X-Client-Channel': 'WEB' },
      });
      retry.current = null;
      setCreating(false);
      setLoadError('');
      setResult(null);
      setPage(1);
      setStatus('DRAFT');
      setRevision(value => value + 1);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'No se pudo guardar el gasto.');
    } finally { setSaving(false); }
  }

  return <div className="module-grid">
    <section className="page-panel page-heading">
      <div><p className="eyebrow">Control administrativo</p><h2>Contabilidad</h2></div>
      {canCreate && <button className="primary-button" type="button" onClick={() => setCreating(true)}>Nuevo gasto</button>}
    </section>
    <section className="page-panel">
      <div className="table-header">
        <h2>Gastos</h2>
        <label className="form-field"><span>Estado</span><select value={status} onChange={event => {
          setResult(null); setLoadError(''); setPage(1); setStatus(event.target.value);
        }}><option value="">Todos</option>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </div>
      {loadError ? <ViewState kind="error" title="No se pudieron cargar los gastos" message={loadError} onRetry={() => {
        setLoadError(''); setRevision(value => value + 1);
      }} /> : !result ? <ViewState kind="loading" title="Cargando gastos..." /> : !result.items.length ?
        <ViewState kind="empty" title="Sin gastos" /> : <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Monto</th><th>Estado</th></tr></thead>
          <tbody>{result.items.map(item => <tr key={item.id}>
            <td>{item.occurredOn}</td><td>{item.description}</td><td>{item.category ?? 'Sin categoría'}</td>
            <td>{money.format(Number(item.totalAmount))}</td><td>{statuses[item.status] ?? item.status}</td>
          </tr>)}</tbody>
        </table></div>}
      {result && <div className="form-actions">
        <button className="ghost-button" disabled={page <= 1} onClick={() => { setResult(null); setPage(page - 1); }}>Anterior</button>
        <span>Página {page}</span>
        <button className="ghost-button" disabled={page >= (result.pagination?.totalPages ?? result.totalPages ?? 1)} onClick={() => { setResult(null); setPage(page + 1); }}>Siguiente</button>
      </div>}
    </section>
    <AccountingLedger canPost={canCreate} />
    {creating && <div className="modal-backdrop"><section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="expense-title">
      <h2 id="expense-title">Nuevo gasto</h2>
      <form className="payment-form" onSubmit={save}>
        <label className="form-field"><span>Fecha</span><input name="date" type="date" required /></label>
        <label className="form-field"><span>Concepto</span><input name="description" maxLength={1000} required /></label>
        <label className="form-field"><span>Categoría</span><input name="category" maxLength={120} /></label>
        <label className="form-field"><span>Monto (Q)</span><input name="amount" min="0.01" step="0.01" type="number" required /></label>
        {formError && <p role="alert">{formError}</p>}
        <div className="form-actions">
          <button className="primary-button" disabled={saving}>{saving ? 'Guardando...' : 'Guardar borrador'}</button>
          <button className="ghost-button" type="button" disabled={saving} onClick={() => { setFormError(''); setCreating(false); }}>Cancelar</button>
        </div>
      </form>
    </section></div>}
  </div>;
}
