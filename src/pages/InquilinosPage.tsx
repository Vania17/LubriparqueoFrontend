import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Pencil, Plus, Search, UserCheck, UserX, X } from 'lucide-react';
import { useAuth } from '../auth/context';
import { FormField } from '../components/FormField';
import { SummaryCard } from '../components/SummaryCard';
import { ViewState } from '../components/ViewState';
import {
  createCustomer,
  assignCustomer,
  getCustomer,
  listCustomerAssignments,
  listCustomers,
  listGuardians,
  reassignCustomer,
  setCustomerActive,
  updateCustomer,
  type Customer,
  type CustomerAssignment,
  type CustomerInput,
  type GuardianUser,
} from '../services/customers';
import {
  activateLeaseContract,
  createLeaseContract,
  listCustomerContracts,
  listRentalUnits,
  updateLeaseContract,
  type ContractInput,
  type LeaseContract,
  type PaymentSchedule,
  type RentalUnit,
} from '../services/rentals';

type ModalMode = 'new' | 'edit' | 'detail';
type SortKey = 'number' | 'legalName' | 'customerType' | 'phone' | 'email' | 'taxId' | 'isActive';
type SortDirection = 'asc' | 'desc';

function optional(form: FormData, field: string) {
  const value = String(form.get(field) ?? '').trim();
  return value || undefined;
}

function customerInput(form: FormData): CustomerInput {
  return {
    customerType: form.get('customerType') === 'COMPANY' ? 'COMPANY' : 'PERSON',
    legalName: String(form.get('legalName') ?? '').trim(),
    tradeName: optional(form, 'tradeName'),
    taxId: optional(form, 'taxId'),
    phone: optional(form, 'phone'),
    email: optional(form, 'email'),
    address: optional(form, 'address'),
    notes: optional(form, 'notes'),
  };
}

function contractConditions(form: FormData) {
  return {
    rentalUnitId: String(form.get('rentalUnitId') ?? ''),
    startDate: String(form.get('startDate') ?? ''),
    paymentSchedule: (form.get('paymentSchedule') === 'ARREARS' ? 'ARREARS' : 'ADVANCE') as PaymentSchedule,
    billingDay: Number(form.get('billingDay')),
    monthlyAmount: String(form.get('monthlyAmount') ?? '').trim(),
  };
}

function newContractNumber(customerId: string, startDate: string) {
  return `LP-${customerId.slice(0, 8).toUpperCase()}-${startDate.replace(/-/g, '')}`;
}

export function InquilinosPage() {
  const { session } = useAuth();
  const canEdit = session?.user.role === 'gerente';
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [assignments, setAssignments] = useState<Record<string, CustomerAssignment | null>>({});
  const [guardians, setGuardians] = useState<GuardianUser[]>([]);
  const [rentalUnits, setRentalUnits] = useState<RentalUnit[]>([]);
  const [selectedContract, setSelectedContract] = useState<LeaseContract | null>(null);
  const activeContract = selectedContract?.status === 'ACTIVE';
  const [guardianFilter, setGuardianFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: 'legalName', direction: 'asc' });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [statusTarget, setStatusTarget] = useState<Customer | null>(null);
  const [assignmentTarget, setAssignmentTarget] = useState<Customer | null>(null);
  const [assignmentHistory, setAssignmentHistory] = useState<CustomerAssignment[]>([]);
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('ready');
  const [historyError, setHistoryError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const load = useCallback(async (query: string, signal?: AbortSignal) => {
    setStatus('loading');
    setError('');
    try {
      const response = await listCustomers(query, signal);
      setCustomers(response.items);
      const detailResults = await Promise.allSettled(response.items.map(customer => getCustomer(customer.id, signal)));
      setAssignments(Object.fromEntries(response.items.map((customer, index) => [
        customer.id,
        detailResults[index].status === 'fulfilled' ? detailResults[index].value.currentAssignment : null,
      ])));
      if (canEdit) {
        setGuardians(await listGuardians(signal));
        try {
          setRentalUnits((await listRentalUnits(signal)).items);
        } catch {
          if (!signal?.aborted) setRentalUnits([]);
        }
      }
      setStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los inquilinos.');
      setStatus('error');
    }
  }, [canEdit]);

  useEffect(() => {
    const controller = new AbortController();
    void load(appliedSearch, controller.signal);
    return () => controller.abort();
  }, [appliedSearch, load]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const summary = useMemo(() => customers.reduce((totals, customer) => {
    totals.active += customer.isActive ? 1 : 0;
    totals.inactive += customer.isActive ? 0 : 1;
    totals.people += customer.customerType === 'PERSON' ? 1 : 0;
    totals.companies += customer.customerType === 'COMPANY' ? 1 : 0;
    return totals;
  }, { active: 0, inactive: 0, people: 0, companies: 0 }), [customers]);

  const visibleCustomers = useMemo(() => guardianFilter === 'all'
    ? customers
    : customers.filter(customer => assignments[customer.id]?.assignedUserId === guardianFilter),
  [assignments, customers, guardianFilter]);

  const sortedCustomers = useMemo(() => [...visibleCustomers].sort((left, right) => {
    if (sort.key === 'number') {
      const comparison = customers.indexOf(left) - customers.indexOf(right);
      return sort.direction === 'asc' ? comparison : -comparison;
    }

    if (sort.key === 'isActive') {
      const comparison = Number(right.isActive) - Number(left.isActive);
      return sort.direction === 'asc' ? comparison : -comparison;
    }

    const leftValue = String(left[sort.key] ?? '');
    const rightValue = String(right[sort.key] ?? '');
    const comparison = leftValue.localeCompare(rightValue, 'es-GT', { numeric: true, sensitivity: 'base' });
    return sort.direction === 'asc' ? comparison : -comparison;
  }), [customers, sort, visibleCustomers]);

  function changeSort(key: SortKey) {
    setSort(current => current.key === key
      ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: 'asc' });
  }

  function sortButton(key: SortKey, label: string) {
    const active = sort.key === key;
    const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
    return <button
      className={`table-sort-button ${active ? 'active' : ''}`}
      onClick={() => changeSort(key)}
      title={`Ordenar por ${label}${active ? ` (${sort.direction === 'asc' ? 'ascendente' : 'descendente'})` : ''}`}
      type="button"
    >
      <span>{label}</span><Icon aria-hidden="true" size={14} />
    </button>;
  }

  async function openEdit(customer: Customer) {
    try {
      const response = await listCustomerContracts(customer.id);
      const contract = response.items.find(item => item.status === 'ACTIVE') ??
        response.items.find(item => item.status === 'DRAFT') ?? null;
      setSelectedContract(contract);
      setSelected(customer);
      setModalMode('edit');
    } catch (contractError) {
      setNotice({
        message: contractError instanceof Error ? contractError.message : 'No se pudieron cargar las condiciones de pago.',
        tone: 'error',
      });
    }
  }

  async function submitCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || saving) return;
    const form = new FormData(event.currentTarget);
    const input = customerInput(form);
    const conditions = contractConditions(form);
    if (!input.legalName) {
      setNotice({ message: 'El nombre del inquilino es obligatorio.', tone: 'error' });
      return;
    }
    if (!activeContract && (!conditions.rentalUnitId || !conditions.startDate || !conditions.monthlyAmount ||
      conditions.billingDay < 1 || conditions.billingDay > 31 || Number(conditions.monthlyAmount) <= 0)) {
      setNotice({ message: 'Completa correctamente las condiciones de pago.', tone: 'error' });
      return;
    }
    setSaving(true);
    try {
      if (modalMode === 'edit' && selected) {
        await updateCustomer(selected.id, input);
        if (selectedContract?.status === 'DRAFT') {
          const updated = await updateLeaseContract(selectedContract.id, conditions);
          setSelectedContract(updated);
          if (updated.status === 'DRAFT') await activateLeaseContract(updated.id);
        } else if (!selectedContract) {
          const contract = await createLeaseContract({
            ...conditions,
            customerId: selected.id,
            contractNumber: newContractNumber(selected.id, conditions.startDate),
          });
          setSelectedContract(contract);
          await activateLeaseContract(contract.id);
        }
      } else {
        const assignedUserId = String(form.get('assignedUserId') ?? '');
        if (!assignedUserId) {
          setNotice({ message: 'Selecciona un responsable.', tone: 'error' });
          setSaving(false);
          return;
        }
        const created = await createCustomer(input);
        try {
          await assignCustomer(created.id, assignedUserId);
          const contractInput: ContractInput = {
            ...conditions,
            customerId: created.id,
            contractNumber: newContractNumber(created.id, conditions.startDate),
          };
          const contract = await createLeaseContract(contractInput);
          await activateLeaseContract(contract.id);
        } catch (assignmentError) {
          setModalMode(null);
          setSelected(null);
          setNotice({
            message: `El inquilino fue creado, pero no se pudo completar su responsable o condiciones de pago: ${assignmentError instanceof Error ? assignmentError.message : 'error desconocido'}`,
            tone: 'error',
          });
          await load(appliedSearch);
          return;
        }
      }
      setModalMode(null);
      setSelected(null);
      setSelectedContract(null);
      setNotice({
        message: modalMode === 'edit' ? 'Inquilino actualizado correctamente.' : 'Inquilino agregado correctamente.',
        tone: 'success',
      });
      await load(appliedSearch);
    } catch (saveError) {
      setNotice({
        message: saveError instanceof Error ? saveError.message : 'No se pudo guardar el inquilino.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus() {
    if (!statusTarget || !canEdit || saving) return;
    setSaving(true);
    try {
      await setCustomerActive(statusTarget.id, !statusTarget.isActive);
      setNotice({
        message: statusTarget.isActive ? 'Inquilino desactivado correctamente.' : 'Inquilino reactivado correctamente.',
        tone: 'success',
      });
      setStatusTarget(null);
      await load(appliedSearch);
    } catch (statusError) {
      setNotice({
        message: statusError instanceof Error ? statusError.message : 'No se pudo cambiar el estado.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignmentTarget || saving) return;
    const assignedUserId = String(new FormData(event.currentTarget).get('assignedUserId') ?? '');
    if (!assignedUserId) {
      setNotice({ message: 'Selecciona un encargado.', tone: 'error' });
      return;
    }
    setSaving(true);
    try {
      const current = assignments[assignmentTarget.id];
      if (current) await reassignCustomer(assignmentTarget.id, assignedUserId);
      else await assignCustomer(assignmentTarget.id, assignedUserId);
      setAssignmentTarget(null);
      setModalMode(null);
      setSelected(null);
      setNotice({ message: current ? 'Encargado reasignado correctamente.' : 'Encargado asignado correctamente.', tone: 'success' });
      await load(appliedSearch);
    } catch (assignmentError) {
      setNotice({ message: assignmentError instanceof Error ? assignmentError.message : 'No se pudo guardar la asignacion.', tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(customer: Customer) {
    setSelected(customer);
    setModalMode('detail');
    setAssignmentHistory([]);
    setHistoryStatus('loading');
    setHistoryError('');
    try {
      setAssignmentHistory(await listCustomerAssignments(customer.id));
      setHistoryStatus('ready');
    } catch (historyLoadError) {
      setHistoryError(historyLoadError instanceof Error ? historyLoadError.message : 'No se pudo cargar el historial.');
      setHistoryStatus('error');
    }
  }

  return <div className="module-grid">
    <section className="page-panel page-heading inquilinos-hero">
      <div>
        <p className="eyebrow">Registro general</p>
        <h2>Inquilinos</h2>
        <p>Datos reales de clientes registrados en Lubriparqueo.</p>
      </div>
      {canEdit && <button className="primary-button compact-button" onClick={() => {
        setSelected(null); setSelectedContract(null); setModalMode('new');
      }} type="button"><Plus size={18} /> Nuevo inquilino</button>}
    </section>

    {notice && <div className={`toast-notice ${notice.tone}`} role="status">{notice.message}</div>}

    <section className="summary-grid compact" aria-label="Resumen inquilinos">
      <SummaryCard helper="Disponibles para operar" label="Activos" tone="good" value={String(summary.active)} />
      <SummaryCard helper="Registros suspendidos" label="Inactivos" tone={summary.inactive ? 'warning' : 'good'} value={String(summary.inactive)} />
      <SummaryCard helper="Clientes individuales" label="Personas" value={String(summary.people)} />
      <SummaryCard helper="Clientes empresariales" label="Empresas" value={String(summary.companies)} />
    </section>

    <section className="page-panel tenant-table-panel">
      <div className="table-header">
        <div><p className="eyebrow">Directorio</p><h2>Listado de inquilinos</h2></div>
        <form className="customer-search" onSubmit={(event) => {
          event.preventDefault(); setAppliedSearch(search.trim());
        }} role="search">
          <div className="customer-search-input">
            <input aria-label="Buscar inquilino" onChange={(event) => {
              const value = event.target.value;
              setSearch(value);
              if (!value.trim()) setAppliedSearch('');
            }} placeholder="Buscar por nombre, NIT o correo" value={search} />
            {search && <button aria-label="Limpiar busqueda" className="search-clear-button" onClick={() => {
              setSearch(''); setAppliedSearch('');
            }} title="Limpiar busqueda" type="button"><X size={16} /></button>}
          </div>
          <button className="icon-button" title="Buscar" type="submit"><Search size={18} /></button>
        </form>
      </div>

      {status === 'ready' && guardians.length > 0 && <div className="guardian-filter" aria-label="Filtrar por encargado">
        <button className={guardianFilter === 'all' ? 'active' : ''} onClick={() => setGuardianFilter('all')} type="button">Todos</button>
        {guardians.map(guardian => <button className={guardianFilter === guardian.id ? 'active' : ''} key={guardian.id} onClick={() => setGuardianFilter(guardian.id)} type="button">{guardian.fullName}</button>)}
      </div>}

      {status === 'loading' && <ViewState kind="loading" title="Cargando inquilinos..." />}
      {status === 'error' && <ViewState kind="error" title="No se pudieron cargar los inquilinos" message={error} onRetry={() => { void load(appliedSearch); }} />}
      {status === 'ready' && customers.length === 0 && <ViewState kind="empty" title={appliedSearch ? 'Sin resultados' : 'Sin inquilinos registrados'} message={appliedSearch ? 'Prueba con otro nombre, NIT o correo.' : undefined} />}
      {status === 'ready' && customers.length > 0 && visibleCustomers.length === 0 && <ViewState kind="empty" title="Sin inquilinos para este encargado" />}
      {status === 'ready' && visibleCustomers.length > 0 && <div className="table-scroll">
        <table className="data-table customer-table">
          <thead><tr>
            <th aria-sort={sort.key === 'number' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('number', 'No.')}</th>
            <th aria-sort={sort.key === 'legalName' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('legalName', 'Inquilino')}</th>
            <th aria-sort={sort.key === 'customerType' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('customerType', 'Tipo')}</th>
            <th aria-sort={sort.key === 'phone' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('phone', 'Telefono')}</th>
            <th aria-sort={sort.key === 'email' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('email', 'Correo')}</th>
            <th aria-sort={sort.key === 'taxId' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('taxId', 'NIT')}</th>
            <th aria-sort={sort.key === 'isActive' ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortButton('isActive', 'Estado')}</th>
            <th>Acciones</th>
          </tr></thead>
          <tbody>{sortedCustomers.map((customer, index) => <tr className={!customer.isActive ? 'row-attention' : ''} key={customer.id}>
            <td className="number-cell">{index + 1}</td>
            <td className="tenant-name-cell"><span>{customer.legalName}</span>{customer.tradeName && <small>{customer.tradeName}</small>}<small className="assignment-name">{assignments[customer.id]?.assignedUserFullName || 'Sin encargado'}</small></td>
            <td>{customer.customerType === 'PERSON' ? 'Persona' : 'Empresa'}</td>
            <td>{customer.phone || '-'}</td>
            <td>{customer.email || '-'}</td>
            <td>{customer.taxId || '-'}</td>
            <td><span className={`customer-status ${customer.isActive ? 'active' : 'inactive'}`}>{customer.isActive ? 'Activo' : 'Inactivo'}</span></td>
            <td><div className="row-actions">
              <button aria-label={`Ver detalle de ${customer.legalName}`} className="icon-button" onClick={() => { void openDetail(customer); }} title="Ver detalle" type="button"><Eye size={16} /></button>
              {canEdit && <button aria-label={`Editar ${customer.legalName}`} className="icon-button" onClick={() => { void openEdit(customer); }} title="Editar" type="button"><Pencil size={16} /></button>}
              {canEdit && <button aria-label={`${customer.isActive ? 'Desactivar' : 'Reactivar'} ${customer.legalName}`} className={`icon-button ${customer.isActive ? 'danger' : ''}`} onClick={() => setStatusTarget(customer)} title={customer.isActive ? 'Desactivar' : 'Reactivar'} type="button">{customer.isActive ? <UserX size={16} /> : <UserCheck size={16} />}</button>}
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>

    {modalMode && <div className="modal-backdrop" role="presentation"><section aria-labelledby="customer-modal-title" aria-modal="true" className="modal-panel" role="dialog">
      <div className="modal-header"><div><p className="eyebrow">{modalMode === 'new' ? 'Nuevo registro' : modalMode === 'edit' ? 'Editar registro' : 'Detalle'}</p><h2 id="customer-modal-title">{modalMode === 'new' ? 'Agregar inquilino' : selected?.legalName}</h2></div><button className="ghost-button" onClick={() => { setModalMode(null); setSelected(null); setSelectedContract(null); }} type="button">Cerrar</button></div>
      {modalMode === 'detail' && selected ? <div className="tenant-detail-grid">
        <div><span>Tipo</span><strong>{selected.customerType === 'PERSON' ? 'Persona' : 'Empresa'}</strong></div>
        <div><span>Nombre comercial</span><strong>{selected.tradeName || '-'}</strong></div>
        <div><span>Telefono</span><strong>{selected.phone || '-'}</strong></div>
        <div><span>Correo</span><strong>{selected.email || '-'}</strong></div>
        <div><span>NIT</span><strong>{selected.taxId || '-'}</strong></div>
        <div><span>Estado</span><strong>{selected.isActive ? 'Activo' : 'Inactivo'}</strong></div>
        <div><span>Encargado</span><strong>{assignments[selected.id]?.assignedUserFullName || 'Sin encargado asignado'}</strong></div>
        <div className="detail-note"><span>Direccion</span><p>{selected.address || 'Sin direccion registrada.'}</p></div>
        <div className="detail-note"><span>Observaciones</span><p>{selected.notes || 'Sin observaciones.'}</p></div>
        <div className="assignment-history detail-note">
          <span>Historial de asignaciones</span>
          {historyStatus === 'loading' && <ViewState kind="loading" title="Cargando historial..." />}
          {historyStatus === 'error' && <ViewState kind="error" title="No se pudo cargar el historial" message={historyError} onRetry={() => { void openDetail(selected); }} />}
          {historyStatus === 'ready' && assignmentHistory.length === 0 && <p>Sin asignaciones registradas.</p>}
          {historyStatus === 'ready' && assignmentHistory.length > 0 && <div className="assignment-history-list">
            {assignmentHistory.map(assignment => <div className="assignment-history-row" key={assignment.id}>
              <strong>{assignment.assignedUserFullName || assignment.assignedUsername || 'Encargado'}</strong>
              <span>{assignment.validFrom}{assignment.validTo ? ` al ${assignment.validTo}` : ' - vigente'}</span>
              <span className={`assignment-status ${assignment.status.toLowerCase()}`}>{assignment.status === 'ACTIVE' ? 'Activa' : assignment.status === 'ENDED' ? 'Finalizada' : 'Cancelada'}</span>
              {assignment.notes && <p>{assignment.notes}</p>}
            </div>)}
          </div>}
        </div>
      </div> : <form className="tenant-edit-form" onSubmit={submitCustomer}>
        <div className="tenant-form-grid">
          <FormField label="Tipo de cliente"><select defaultValue={selected?.customerType ?? 'PERSON'} disabled={modalMode === 'edit'} name="customerType"><option value="PERSON">Persona</option><option value="COMPANY">Empresa</option></select></FormField>
          <FormField label="Nombre completo o razon social"><input defaultValue={selected?.legalName ?? ''} maxLength={180} name="legalName" required /></FormField>
          {modalMode === 'new' && <FormField label="Responsable"><select defaultValue="" name="assignedUserId" required><option disabled value="">Selecciona un responsable</option>{guardians.map(guardian => <option key={guardian.id} value={guardian.id}>{guardian.fullName}</option>)}</select></FormField>}
          <FormField label="Nombre comercial"><input defaultValue={selected?.tradeName ?? ''} maxLength={180} name="tradeName" /></FormField>
          <FormField label="NIT"><input defaultValue={selected?.taxId ?? ''} maxLength={30} name="taxId" /></FormField>
          <FormField label="Telefono"><input defaultValue={selected?.phone ?? ''} maxLength={40} name="phone" /></FormField>
          <FormField label="Correo"><input defaultValue={selected?.email ?? ''} maxLength={254} name="email" type="email" /></FormField>
          <FormField label="Direccion"><textarea defaultValue={selected?.address ?? ''} name="address" rows={2} /></FormField>
          <FormField label="Observaciones"><textarea defaultValue={selected?.notes ?? ''} name="notes" rows={2} /></FormField>
        </div>
        <fieldset className="tenant-payment-section" disabled={activeContract}>
          <legend>{activeContract ? 'Condiciones de pago del contrato activo (solo lectura)' : 'Condiciones de pago'}</legend>
          <div className="tenant-payment-grid">
            <FormField label="Plan de pago"><select defaultValue={selectedContract?.paymentSchedule ?? 'ADVANCE'} name="paymentSchedule" required><option value="ADVANCE">Anticipado</option><option value="ARREARS">Vencido</option></select></FormField>
            <FormField label="Dia acordado"><input defaultValue={selectedContract?.billingDay ?? 15} max={31} min={1} name="billingDay" required type="number" /></FormField>
            <FormField label="Mensualidad"><input defaultValue={selectedContract?.monthlyAmount ?? ''} min="0.01" name="monthlyAmount" placeholder="Q 0.00" required step="0.01" type="number" /></FormField>
            <FormField label="Fecha de inicio"><input defaultValue={selectedContract?.startDate ?? new Date().toISOString().slice(0, 10)} name="startDate" required type="date" /></FormField>
            <FormField label="Espacio o local"><select defaultValue={selectedContract?.rentalUnitId ?? ''} name="rentalUnitId" required><option disabled value="">Selecciona un espacio</option>{rentalUnits.filter(unit => unit.status === 'AVAILABLE' || unit.id === selectedContract?.rentalUnitId).map(unit => <option key={unit.id} value={unit.id}>{unit.code} - {unit.name}</option>)}</select></FormField>
          </div>
        </fieldset>
        {modalMode === 'edit' && selected && <div className="edit-assignment-section">
          <div><span>Encargado actual</span><strong>{assignments[selected.id]?.assignedUserFullName || 'Sin encargado asignado'}</strong></div>
          <button className="ghost-button" onClick={() => setAssignmentTarget(selected)} type="button">{assignments[selected.id] ? 'Cambiar encargado' : 'Asignar encargado'}</button>
        </div>}
        <div className="form-actions"><button className="primary-button" disabled={saving} type="submit">{saving ? 'Guardando...' : 'Guardar cambios'}</button><button className="ghost-button" disabled={saving} onClick={() => { setModalMode(null); setSelected(null); setSelectedContract(null); }} type="button">Cancelar</button></div>
      </form>}
    </section></div>}

    {statusTarget && <div className="modal-backdrop" role="presentation"><section aria-labelledby="customer-status-title" aria-modal="true" className="confirm-modal" role="dialog">
      <div><p className="eyebrow">Confirmar cambio</p><h2 id="customer-status-title">{statusTarget.isActive ? 'Desactivar' : 'Reactivar'} inquilino</h2><p>{statusTarget.isActive ? 'El registro dejará de estar disponible para nuevas operaciones, pero conservará su historial.' : 'El registro volverá a estar disponible para operar.'}</p></div>
      <div className="form-actions"><button className={statusTarget.isActive ? 'danger-button' : 'primary-button'} disabled={saving} onClick={() => { void changeStatus(); }} type="button">{saving ? 'Guardando...' : statusTarget.isActive ? 'Desactivar' : 'Reactivar'}</button><button className="ghost-button" disabled={saving} onClick={() => setStatusTarget(null)} type="button">Cancelar</button></div>
    </section></div>}

    {assignmentTarget && <div className="modal-backdrop assignment-backdrop" role="presentation"><section aria-labelledby="assignment-title" aria-modal="true" className="confirm-modal" role="dialog">
      <div><p className="eyebrow">Responsable del inquilino</p><h2 id="assignment-title">{assignments[assignmentTarget.id] ? 'Cambiar encargado' : 'Asignar encargado'}</h2><p>{assignmentTarget.legalName}</p></div>
      <form className="assignment-form" onSubmit={saveAssignment}>
        <FormField label="Encargado"><select defaultValue={assignments[assignmentTarget.id]?.assignedUserId ?? ''} name="assignedUserId" required><option disabled value="">Selecciona un encargado</option>{guardians.map(guardian => <option key={guardian.id} value={guardian.id}>{guardian.fullName}</option>)}</select></FormField>
        <div className="form-actions"><button className="primary-button" disabled={saving} type="submit">{saving ? 'Guardando...' : 'Guardar asignacion'}</button><button className="ghost-button" disabled={saving} onClick={() => setAssignmentTarget(null)} type="button">Cancelar</button></div>
      </form>
    </section></div>}
  </div>;
}
