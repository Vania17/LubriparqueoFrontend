import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Ban, CircleDollarSign, Eye, X } from 'lucide-react';
import { useAuth } from '../auth/context';
import { SummaryCard } from '../components/SummaryCard';
import { ViewState } from '../components/ViewState';
import {
  getBillingSummary,
  getPaymentDetail,
  listBillingObligations,
  listCustomerPayments,
  previewPayment,
  registerPayment,
  voidPayment,
  type BillingObligation,
  type BillingSummary,
  type PaymentMethod,
  type PaymentPreview,
  type PaymentPreviewInput,
  type PaymentRecord,
  type PaymentResult,
} from '../services/billing';
import { getCustomer, listCustomers, type Customer } from '../services/customers';
import { listCustomerContracts, type LeaseContract } from '../services/rentals';

type LoadStatus = 'loading' | 'ready' | 'error';
type MonthlyPaymentStatus = 'PAID' | 'PARTIAL' | 'PENDING' | 'OVERDUE' | 'NO_CHARGE';
type MonthlySortKey = 'customerName' | 'balance' | 'dueDate' | 'status';

type MonthlyControlRow = {
  customerId: string;
  customerName: string;
  guardianName: string;
  paymentSchedule?: 'ADVANCE' | 'ARREARS';
  expected: number;
  paid: number;
  balance: number;
  dueDate?: string;
  status: MonthlyPaymentStatus;
};

const monthlyStatusLabel: Record<MonthlyPaymentStatus, string> = {
  PAID: 'Pagado', PARTIAL: 'Parcial', PENDING: 'Pendiente',
  OVERDUE: 'Moroso', NO_CHARGE: 'Sin cargo',
};

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function quetzales(value: string | number | undefined) {
  const amount = Number(value ?? 0);
  return new Intl.NumberFormat('es-GT', {
    style: 'currency', currency: 'GTQ', minimumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0).replace('GTQ', 'Q');
}

const obligationStatus = {
  PENDING: 'Pendiente', PARTIAL: 'Parcial', PAID: 'Pagado',
  OVERDUE: 'Moroso', CANCELLED: 'Cancelado',
} as const;

const paymentMethodLabel: Record<PaymentMethod, string> = {
  CASH: 'Efectivo', BANK_TRANSFER: 'Transferencia', CARD: 'Tarjeta',
  CHECK: 'Cheque', OTHER: 'Otro',
};

const paymentStatusLabel = {
  DRAFT: 'Borrador', CONFIRMED: 'Confirmado', VOIDED: 'Anulado',
} as const;

function shortDate(value: string) {
  return new Intl.DateTimeFormat('es-GT', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

function billingMonth(value: string) {
  return new Intl.DateTimeFormat('es-GT', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

export function PagosPage() {
  const { session } = useAuth();
  const canVoidPayments = session?.user.role === 'gerente';
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customersStatus, setCustomersStatus] = useState<LoadStatus>('loading');
  const [customersError, setCustomersError] = useState('');
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [summaryStatus, setSummaryStatus] = useState<LoadStatus>('ready');
  const [summaryError, setSummaryError] = useState('');
  const [obligations, setObligations] = useState<BillingObligation[]>([]);
  const [obligationsStatus, setObligationsStatus] = useState<LoadStatus>('ready');
  const [obligationsError, setObligationsError] = useState('');
  const [contracts, setContracts] = useState<LeaseContract[]>([]);
  const [selectedObligationIds, setSelectedObligationIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [previewStatus, setPreviewStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [previewError, setPreviewError] = useState('');
  const [preparedPayment, setPreparedPayment] = useState<(PaymentPreviewInput & { idempotencyKey: string }) | null>(null);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentFormVersion, setPaymentFormVersion] = useState(0);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [paymentsStatus, setPaymentsStatus] = useState<LoadStatus>('ready');
  const [paymentsError, setPaymentsError] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('ALL');
  const [paymentDateFrom, setPaymentDateFrom] = useState('');
  const [paymentDateTo, setPaymentDateTo] = useState('');
  const [paymentDetail, setPaymentDetail] = useState<PaymentResult | null>(null);
  const [paymentDetailStatus, setPaymentDetailStatus] = useState<LoadStatus>('ready');
  const [paymentDetailError, setPaymentDetailError] = useState('');
  const [voidTarget, setVoidTarget] = useState<{ payment: PaymentRecord; idempotencyKey: string } | null>(null);
  const [voidingPayment, setVoidingPayment] = useState(false);
  const [controlMonth, setControlMonth] = useState(currentMonth);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyControlRow[]>([]);
  const [monthlyStatus, setMonthlyStatus] = useState<LoadStatus>('loading');
  const [monthlyError, setMonthlyError] = useState('');
  const [monthlyStatusFilter, setMonthlyStatusFilter] = useState('ALL');
  const [monthlyPlanFilter, setMonthlyPlanFilter] = useState('ALL');
  const [monthlySearch, setMonthlySearch] = useState('');
  const [monthlyGuardianFilter, setMonthlyGuardianFilter] = useState('ALL');
  const [monthlySort, setMonthlySort] = useState<{ key: MonthlySortKey; direction: 'asc' | 'desc' }>({ key: 'customerName', direction: 'asc' });
  const [paymentView, setPaymentView] = useState<'monthly' | 'account'>('monthly');

  const loadCustomers = useCallback(async (signal?: AbortSignal) => {
    setCustomersStatus('loading');
    setCustomersError('');
    try {
      const response = await listCustomers('', signal);
      const activeCustomers = response.items.filter(customer => customer.isActive);
      setCustomers(activeCustomers);
      setSelectedCustomerId(current => activeCustomers.some(customer => customer.id === current)
        ? current
        : activeCustomers[0]?.id ?? '');
      setCustomersStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setCustomersError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los inquilinos.');
      setCustomersStatus('error');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCustomers(controller.signal);
    return () => controller.abort();
  }, [loadCustomers]);

  const loadMonthlyControl = useCallback(async (customerList: Customer[], month: string, signal?: AbortSignal) => {
    setMonthlyStatus('loading');
    setMonthlyError('');
    const billingPeriod = `${month}-01`;
    try {
      const results = await Promise.allSettled(customerList.map(async customer => {
        const [obligationsResponse, contractsResponse, detailResponse] = await Promise.allSettled([
          listBillingObligations(customer.id, signal),
          listCustomerContracts(customer.id, signal),
          getCustomer(customer.id, signal),
        ]);
        if (obligationsResponse.status === 'rejected') throw obligationsResponse.reason;
        const monthObligations = obligationsResponse.value.items.filter(item =>
          item.billingPeriod.slice(0, 10) === billingPeriod && item.lifecycleStatus !== 'CANCELLED');
        const contractsForCustomer = contractsResponse.status === 'fulfilled' ? contractsResponse.value.items : [];
        const schedules = monthObligations
          .map(item => item.paymentSchedule ?? contractsForCustomer.find(contract => contract.id === item.sourceId)?.paymentSchedule)
          .filter((schedule): schedule is 'ADVANCE' | 'ARREARS' => Boolean(schedule));
        const expected = monthObligations.reduce((total, item) => total + Number(item.originalAmount), 0);
        const paid = monthObligations.reduce((total, item) => total + Number(item.appliedAmount), 0);
        const balance = monthObligations.reduce((total, item) => total + Number(item.balance), 0);
        const dueDates = monthObligations.map(item => item.dueDate).sort();
        let status: MonthlyPaymentStatus = 'NO_CHARGE';
        if (monthObligations.some(item => item.derivedStatus === 'OVERDUE')) status = 'OVERDUE';
        else if (balance <= 0 && monthObligations.length > 0) status = 'PAID';
        else if (paid > 0) status = 'PARTIAL';
        else if (monthObligations.length > 0) status = 'PENDING';
        return {
          customerId: customer.id,
          customerName: customer.legalName,
          guardianName: detailResponse.status === 'fulfilled'
            ? detailResponse.value.currentAssignment?.assignedUserFullName || 'Sin encargado'
            : 'No disponible',
          paymentSchedule: schedules[0] ?? contractsForCustomer.find(contract => contract.status === 'ACTIVE')?.paymentSchedule,
          expected,
          paid,
          balance,
          dueDate: dueDates[0],
          status,
        } satisfies MonthlyControlRow;
      }));
      if (signal?.aborted) return;
      const rows = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      if (customerList.length > 0 && rows.length === 0) throw new Error('No se pudo consultar el control mensual.');
      setMonthlyRows(rows);
      setMonthlyStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setMonthlyError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el control mensual.');
      setMonthlyStatus('error');
    }
  }, []);

  useEffect(() => {
    if (customersStatus !== 'ready') return;
    const controller = new AbortController();
    void loadMonthlyControl(customers, controlMonth, controller.signal);
    return () => controller.abort();
  }, [controlMonth, customers, customersStatus, loadMonthlyControl]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const loadSummary = useCallback(async (customerId: string, signal?: AbortSignal) => {
    setSummaryStatus('loading');
    setSummaryError('');
    setSummary(null);
    try {
      setSummary(await getBillingSummary(customerId, signal));
      setSummaryStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setSummaryError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el estado de cuenta.');
      setSummaryStatus('error');
    }
  }, []);

  const loadObligations = useCallback(async (customerId: string, signal?: AbortSignal) => {
    setObligationsStatus('loading');
    setObligationsError('');
    setObligations([]);
    try {
      const response = await listBillingObligations(customerId, signal);
      setObligations(response.items);
      setSelectedObligationIds([]);
      setObligationsStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setObligationsError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar las obligaciones.');
      setObligationsStatus('error');
    }
  }, []);

  const loadPaymentPlans = useCallback(async (customerId: string, signal?: AbortSignal) => {
    try {
      const response = await listCustomerContracts(customerId, signal);
      setContracts(response.items);
    } catch {
      if (!signal?.aborted) setContracts([]);
    }
  }, []);

  const loadPayments = useCallback(async (customerId: string, signal?: AbortSignal) => {
    setPaymentsStatus('loading');
    setPaymentsError('');
    setPayments([]);
    try {
      const response = await listCustomerPayments(customerId, signal);
      setPayments(response.items);
      setPaymentsStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setPaymentsError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el historial de pagos.');
      setPaymentsStatus('error');
    }
  }, []);

  useEffect(() => {
    setPreview(null);
    setPreparedPayment(null);
    setPaymentAmount('');
    setConfirmingPayment(false);
    setPreviewStatus('idle');
    setPreviewError('');
    if (!selectedCustomerId) {
      setSummary(null);
      setObligations([]);
      setPayments([]);
      setContracts([]);
      setSummaryStatus('ready');
      setObligationsStatus('ready');
      setPaymentsStatus('ready');
      return;
    }
    const controller = new AbortController();
    void loadSummary(selectedCustomerId, controller.signal);
    void loadObligations(selectedCustomerId, controller.signal);
    void loadPayments(selectedCustomerId, controller.signal);
    void loadPaymentPlans(selectedCustomerId, controller.signal);
    return () => controller.abort();
  }, [loadObligations, loadPaymentPlans, loadPayments, loadSummary, selectedCustomerId]);

  const selectedCustomer = customers.find(customer => customer.id === selectedCustomerId);
  const hasPaymentCredit = payments.some(payment => Number(payment.unappliedAmount) > 0);
  const filteredPayments = useMemo(() => payments.filter(payment => {
    const paymentDate = payment.receivedAt.slice(0, 10);
    return (paymentStatusFilter === 'ALL' || payment.status === paymentStatusFilter) &&
      (paymentMethodFilter === 'ALL' || payment.paymentMethod === paymentMethodFilter) &&
      (!paymentDateFrom || paymentDate >= paymentDateFrom) &&
      (!paymentDateTo || paymentDate <= paymentDateTo);
  }), [paymentDateFrom, paymentDateTo, paymentMethodFilter, paymentStatusFilter, payments]);
  const paymentPlanBySource = useMemo(() => new Map(
    contracts.map(contract => [contract.id, contract.paymentSchedule]),
  ), [contracts]);
  const selectableObligations = useMemo(() => obligations.filter(obligation =>
    obligation.lifecycleStatus === 'ACTIVE' && Number(obligation.balance) > 0), [obligations]);
  const selectedObligations = useMemo(() => selectableObligations.filter(obligation =>
    selectedObligationIds.includes(obligation.id)), [selectableObligations, selectedObligationIds]);
  const selectedDebt = useMemo(() => selectedObligations.reduce((total, obligation) =>
    total + Number(obligation.balance), 0), [selectedObligations]);
  const filteredMonthlyRows = useMemo(() => monthlyRows.filter(row =>
    (monthlyStatusFilter === 'ALL' || row.status === monthlyStatusFilter) &&
    (monthlyPlanFilter === 'ALL' || row.paymentSchedule === monthlyPlanFilter) &&
    (monthlyGuardianFilter === 'ALL' || row.guardianName === monthlyGuardianFilter) &&
    (!monthlySearch.trim() || row.customerName.toLocaleLowerCase('es-GT').includes(monthlySearch.trim().toLocaleLowerCase('es-GT'))),
  ), [monthlyGuardianFilter, monthlyPlanFilter, monthlyRows, monthlySearch, monthlyStatusFilter]);
  const monthlyGuardians = useMemo(() => [...new Set(monthlyRows.map(row => row.guardianName))]
    .sort((left, right) => left.localeCompare(right, 'es-GT')), [monthlyRows]);
  const sortedMonthlyRows = useMemo(() => [...filteredMonthlyRows].sort((left, right) => {
    let comparison = 0;
    if (monthlySort.key === 'balance') comparison = left.balance - right.balance;
    else if (monthlySort.key === 'dueDate') comparison = (left.dueDate ?? '9999-12-31').localeCompare(right.dueDate ?? '9999-12-31');
    else if (monthlySort.key === 'status') comparison = monthlyStatusLabel[left.status].localeCompare(monthlyStatusLabel[right.status], 'es-GT');
    else comparison = left.customerName.localeCompare(right.customerName, 'es-GT', { sensitivity: 'base' });
    return monthlySort.direction === 'asc' ? comparison : -comparison;
  }), [filteredMonthlyRows, monthlySort]);
  const monthlyTotals = useMemo(() => monthlyRows.reduce((totals, row) => ({
    expected: totals.expected + row.expected,
    paid: totals.paid + row.paid,
    balance: totals.balance + row.balance,
    overdue: totals.overdue + Number(row.status === 'OVERDUE'),
  }), { expected: 0, paid: 0, balance: 0, overdue: 0 }), [monthlyRows]);
  const hasPaymentFilters = paymentStatusFilter !== 'ALL' || paymentMethodFilter !== 'ALL' ||
    Boolean(paymentDateFrom) || Boolean(paymentDateTo);

  function clearPaymentFilters() {
    setPaymentStatusFilter('ALL');
    setPaymentMethodFilter('ALL');
    setPaymentDateFrom('');
    setPaymentDateTo('');
  }

  function changeMonthlySort(key: MonthlySortKey) {
    setMonthlySort(current => current.key === key
      ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
      : { key, direction: 'asc' });
  }

  function monthlySortButton(key: MonthlySortKey, label: string) {
    const active = monthlySort.key === key;
    const Icon = !active ? ArrowUpDown : monthlySort.direction === 'asc' ? ArrowUp : ArrowDown;
    return <button className={`table-sort-button ${active ? 'active' : ''}`} onClick={() => changeMonthlySort(key)} title={`Ordenar por ${label}`} type="button"><span>{label}</span><Icon aria-hidden="true" size={14} /></button>;
  }

  function openCustomerAccount(customerId: string) {
    setSelectedCustomerId(customerId);
    setPaymentView('account');
    window.setTimeout(() => document.getElementById('account-selector')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  async function openPaymentDetail(paymentId: string) {
    setPaymentDetail(null);
    setPaymentDetailError('');
    setPaymentDetailStatus('loading');
    try {
      setPaymentDetail(await getPaymentDetail(paymentId));
      setPaymentDetailStatus('ready');
    } catch (detailError) {
      setPaymentDetailError(detailError instanceof Error ? detailError.message : 'No se pudo cargar el detalle del pago.');
      setPaymentDetailStatus('error');
    }
  }

  function requestPaymentVoid(payment: PaymentRecord) {
    setPaymentDetail(null);
    setPaymentDetailStatus('ready');
    setVoidTarget({ payment, idempotencyKey: crypto.randomUUID() });
  }

  async function submitPaymentVoid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCustomer || !voidTarget || voidingPayment) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (!reason) return;
    setVoidingPayment(true);
    try {
      const result = await voidPayment(voidTarget.payment.id, reason, voidTarget.idempotencyKey);
      await Promise.all([
        loadSummary(selectedCustomer.id),
        loadObligations(selectedCustomer.id),
        loadPayments(selectedCustomer.id),
      ]);
      setVoidTarget(null);
      setNotice({ message: `Pago No. ${result.payment.paymentNumber} anulado correctamente.`, tone: 'success' });
    } catch (voidError) {
      setNotice({ message: voidError instanceof Error ? voidError.message : 'No se pudo anular el pago.', tone: 'error' });
    } finally {
      setVoidingPayment(false);
    }
  }

  function toggleObligation(id: string) {
    setPreview(null);
    setPreparedPayment(null);
    setSelectedObligationIds(current => current.includes(id)
      ? current.filter(obligationId => obligationId !== id)
      : [...current, id]);
  }

  function selectAllObligations() {
    setPreview(null);
    setPreparedPayment(null);
    setSelectedObligationIds(selectableObligations.map(obligation => obligation.id));
  }

  function clearSelectedObligations() {
    setPreview(null);
    setPreparedPayment(null);
    setSelectedObligationIds([]);
  }

  function prepareSelectedObligations() {
    if (selectedObligations.length === 0) return;
    setPreview(null);
    setPreparedPayment(null);
    setPaymentAmount(selectedDebt.toFixed(2));
    window.setTimeout(() => document.getElementById('payment-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  async function submitPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCustomer || previewStatus === 'loading') return;
    const form = new FormData(event.currentTarget);
    const totalAmount = String(form.get('totalAmount') ?? '').trim();
    if (!totalAmount || Number(totalAmount) <= 0) {
      setPreviewError('Ingresa un monto mayor que cero.');
      setPreviewStatus('error');
      return;
    }
    const hasOutstandingObligations = obligations.some(obligation =>
      obligation.lifecycleStatus === 'ACTIVE' && Number(obligation.balance) > 0);
    if (hasOutstandingObligations && selectedObligationIds.length === 0) {
      setPreviewError('Selecciona al menos una obligación pendiente.');
      setPreviewStatus('error');
      return;
    }
    setPreviewStatus('loading');
    setPreviewError('');
    setPreview(null);
    setPreparedPayment(null);
    try {
      const input: PaymentPreviewInput = {
        totalAmount,
        paymentMethod: String(form.get('paymentMethod')) as PaymentMethod,
        externalReference: String(form.get('externalReference') ?? '').trim() || undefined,
        notes: String(form.get('notes') ?? '').trim() || undefined,
        selectedObligationIds,
        clientOccurredAt: new Date().toISOString(),
      };
      setPreview(await previewPayment(selectedCustomer.id, input));
      setPreparedPayment({ ...input, idempotencyKey: crypto.randomUUID() });
      setConfirmingPayment(true);
      setPreviewStatus('idle');
    } catch (previewRequestError) {
      setPreviewError(previewRequestError instanceof Error ? previewRequestError.message : 'No se pudo calcular la aplicación del pago.');
      setPreviewStatus('error');
    }
  }

  function invalidatePreview() {
    setPreview(null);
    setPreparedPayment(null);
    setPreviewError('');
    setPreviewStatus('idle');
  }

  function closePaymentPreview() {
    if (savingPayment) return;
    setConfirmingPayment(false);
    setPreview(null);
    setPreparedPayment(null);
  }

  async function confirmPayment() {
    if (!selectedCustomer || !preparedPayment || savingPayment) return;
    setSavingPayment(true);
    try {
      const { idempotencyKey, ...input } = preparedPayment;
      const payment = await registerPayment(selectedCustomer.id, input, idempotencyKey);
      await Promise.all([
        loadSummary(selectedCustomer.id),
        loadObligations(selectedCustomer.id),
        loadPayments(selectedCustomer.id),
      ]);
      setConfirmingPayment(false);
      setPreview(null);
      setPreparedPayment(null);
      setPaymentFormVersion(version => version + 1);
      setPaymentAmount('');
      setNotice({ message: `Pago No. ${payment.payment.paymentNumber} registrado correctamente.`, tone: 'success' });
    } catch (paymentError) {
      setNotice({
        message: paymentError instanceof Error ? paymentError.message : 'No se pudo registrar el pago.',
        tone: 'error',
      });
    } finally {
      setSavingPayment(false);
    }
  }

  return <div className="module-grid">
    {notice && <div className={`toast-notice ${notice.tone}`} role="status">{notice.message}</div>}
    <section className="page-panel page-heading payment-heading">
      <div>
        <p className="eyebrow">Cobros y abonos</p>
        <h2>Estado de cuenta</h2>
        <p>Consulta el saldo actual de cada inquilino antes de registrar un pago.</p>
      </div>
    </section>

    <div aria-label="Vistas de pagos" className="payment-view-tabs" role="tablist">
      <button aria-selected={paymentView === 'monthly'} className={paymentView === 'monthly' ? 'active' : ''} onClick={() => setPaymentView('monthly')} role="tab" type="button">Control mensual</button>
      <button aria-selected={paymentView === 'account'} className={paymentView === 'account' ? 'active' : ''} onClick={() => setPaymentView('account')} role="tab" type="button">Cuenta individual</button>
    </div>

    {paymentView === 'monthly' && <section className="page-panel monthly-control-panel">
      <div className="table-header monthly-control-header">
        <div><p className="eyebrow">Vista general</p><h2>Control mensual de inquilinos</h2><p>Revisa quién pagó y cuánto queda pendiente durante el mes.</p></div>
        <label className="month-selector"><span>Mes</span><input aria-label="Mes del control" onChange={event => setControlMonth(event.target.value)} type="month" value={controlMonth} /></label>
      </div>

      {monthlyStatus === 'loading' && <ViewState kind="loading" title="Preparando control mensual..." message="Consultando los registros de cada inquilino." />}
      {monthlyStatus === 'error' && <ViewState kind="error" title="No se pudo cargar el control mensual" message={monthlyError} onRetry={() => { void loadMonthlyControl(customers, controlMonth); }} />}
      {monthlyStatus === 'ready' && <>
        <div className="summary-grid compact monthly-control-summary">
          <SummaryCard helper="Total del mes" label="Esperado" value={quetzales(monthlyTotals.expected)} />
          <SummaryCard helper="Pagos aplicados" label="Cobrado" tone="good" value={quetzales(monthlyTotals.paid)} />
          <SummaryCard helper="Falta por cobrar" label="Pendiente" tone={monthlyTotals.balance > 0 ? 'warning' : 'good'} value={quetzales(monthlyTotals.balance)} />
          <SummaryCard helper="Necesitan seguimiento" label="Morosos" tone={monthlyTotals.overdue > 0 ? 'danger' : 'good'} value={String(monthlyTotals.overdue)} />
        </div>
        <div className="monthly-control-filters">
          <label className="form-field"><span>Buscar inquilino</span><input onChange={event => setMonthlySearch(event.target.value)} placeholder="Nombre del inquilino" value={monthlySearch} /></label>
          <label className="form-field"><span>Encargado</span><select onChange={event => setMonthlyGuardianFilter(event.target.value)} value={monthlyGuardianFilter}><option value="ALL">Todos</option>{monthlyGuardians.map(guardian => <option key={guardian} value={guardian}>{guardian}</option>)}</select></label>
          <label className="form-field"><span>Plan</span><select onChange={event => setMonthlyPlanFilter(event.target.value)} value={monthlyPlanFilter}><option value="ALL">Todos</option><option value="ADVANCE">Anticipado</option><option value="ARREARS">Vencido</option></select></label>
          <label className="form-field"><span>Estado</span><select onChange={event => setMonthlyStatusFilter(event.target.value)} value={monthlyStatusFilter}><option value="ALL">Todos</option><option value="PAID">Pagado</option><option value="PARTIAL">Parcial</option><option value="PENDING">Pendiente</option><option value="OVERDUE">Moroso</option><option value="NO_CHARGE">Sin cargo</option></select></label>
        </div>
        {sortedMonthlyRows.length === 0 ? <ViewState kind="empty" title="Sin resultados para estos filtros" message="Cambia el mes o limpia los filtros para ver otros inquilinos." /> : <div className="table-scroll monthly-control-scroll">
          <table className="data-table monthly-control-table">
            <thead><tr><th>{monthlySortButton('customerName', 'Inquilino')}</th><th>Encargado</th><th>Plan</th><th>Mensualidad</th><th>Pagó</th><th>{monthlySortButton('balance', 'Pendiente')}</th><th>{monthlySortButton('dueDate', 'Vencimiento')}</th><th>{monthlySortButton('status', 'Estado')}</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>{sortedMonthlyRows.map(row => <tr key={row.customerId}>
              <td title={row.customerName}>{row.customerName}</td>
              <td>{row.guardianName}</td>
              <td><span className={`payment-plan ${row.paymentSchedule?.toLowerCase() ?? 'unknown'}`}>{row.paymentSchedule === 'ADVANCE' ? 'Anticipado' : row.paymentSchedule === 'ARREARS' ? 'Vencido' : 'No definido'}</span></td>
              <td className="money-cell">{quetzales(row.expected)}</td>
              <td className="money-cell positive">{quetzales(row.paid)}</td>
              <td className={`money-cell ${row.balance > 0 ? 'pending' : ''}`}>{quetzales(row.balance)}</td>
              <td>{row.dueDate ? shortDate(row.dueDate) : '-'}</td>
              <td><span className={`obligation-status ${row.status.toLowerCase()}`}>{monthlyStatusLabel[row.status]}</span></td>
              <td><button aria-label={`Ver cuenta de ${row.customerName}`} className="icon-button" onClick={() => openCustomerAccount(row.customerId)} title="Ver cuenta" type="button"><Eye size={17} /></button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      </>}
    </section>}

    {paymentView === 'account' && <>
    <section className="page-panel account-selector-panel" id="account-selector">
      <div className="account-selector-copy">
        <CircleDollarSign aria-hidden="true" size={24} />
        <div><p className="eyebrow">Inquilino</p><h2>Seleccionar cuenta</h2></div>
      </div>

      {customersStatus === 'loading' && <ViewState kind="loading" title="Cargando inquilinos..." />}
      {customersStatus === 'error' && <ViewState kind="error" title="No se pudieron cargar los inquilinos" message={customersError} onRetry={() => { void loadCustomers(); }} />}
      {customersStatus === 'ready' && customers.length === 0 && <ViewState kind="empty" title="No hay inquilinos activos" message="Registra o activa un inquilino antes de consultar pagos." />}
      {customersStatus === 'ready' && customers.length > 0 && <label className="account-customer-select">
        <span>Inquilino</span>
        <select onChange={event => setSelectedCustomerId(event.target.value)} value={selectedCustomerId}>
          {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.legalName}{customer.tradeName ? ` - ${customer.tradeName}` : ''}</option>)}
        </select>
      </label>}
    </section>

    {selectedCustomer && <section aria-label={`Estado de cuenta de ${selectedCustomer.legalName}`}>
      <div className="account-summary-heading">
        <div><p className="eyebrow">Resumen financiero</p><h2>{selectedCustomer.legalName}</h2></div>
      </div>
      {summaryStatus === 'loading' && <div className="page-panel"><ViewState kind="loading" title="Consultando estado de cuenta..." /></div>}
      {summaryStatus === 'error' && <div className="page-panel"><ViewState kind="error" title="No se pudo cargar el estado de cuenta" message={summaryError} onRetry={() => { void loadSummary(selectedCustomer.id); }} /></div>}
      {summaryStatus === 'ready' && summary && <div className="summary-grid compact payment-summary-grid">
        <SummaryCard helper="Total generado" label="Monto original" value={quetzales(summary.originalAmount)} />
        <SummaryCard helper="Pagos aplicados" label="Abonado" tone="good" value={quetzales(summary.appliedAmount)} />
        <SummaryCard helper="Por cobrar" label="Saldo pendiente" tone={Number(summary.balance) > 0 ? 'danger' : 'good'} value={quetzales(summary.balance)} />
        <SummaryCard helper="Disponible para aplicar" label="Saldo a favor" tone={Number(summary.creditAvailable) > 0 ? 'warning' : 'neutral'} value={quetzales(summary.creditAvailable)} />
      </div>}
    </section>}

    {selectedCustomer && <section className="page-panel payment-obligations-panel">
      <div className="table-header">
        <div><p className="eyebrow">Detalle mensual</p><h2>Obligaciones</h2></div>
        {obligationsStatus === 'ready' && <span className="table-caption">{obligations.length} registros</span>}
      </div>
      {obligationsStatus === 'loading' && <ViewState kind="loading" title="Cargando obligaciones..." />}
      {obligationsStatus === 'error' && <ViewState kind="error" title="No se pudieron cargar las obligaciones" message={obligationsError} onRetry={() => { void loadObligations(selectedCustomer.id); }} />}
      {obligationsStatus === 'ready' && obligations.length === 0 && <ViewState kind="empty" title="Sin obligaciones registradas" message="Este inquilino todavía no tiene mensualidades generadas." />}
      {obligationsStatus === 'ready' && obligations.length > 0 && <div className="table-scroll">
        <table className="data-table obligations-table">
          <thead><tr><th><span className="sr-only">Seleccionar</span></th><th>Periodo</th><th>Plan</th><th>Concepto</th><th>Vencimiento</th><th>Monto</th><th>Abonado</th><th>Saldo</th><th>Estado</th></tr></thead>
          <tbody>{obligations.map(obligation => {
            const paymentPlan = obligation.paymentSchedule ??
              (obligation.sourceType === 'LEASE' ? paymentPlanBySource.get(obligation.sourceId) : undefined);
            const canSelectForPayment = obligation.lifecycleStatus === 'ACTIVE' && Number(obligation.balance) > 0;
            return <tr className={obligation.derivedStatus === 'OVERDUE' ? 'row-attention' : ''} key={obligation.id}>
            <td>{canSelectForPayment && <input aria-label={`Seleccionar ${billingMonth(obligation.billingPeriod)}`} checked={selectedObligationIds.includes(obligation.id)} onChange={() => toggleObligation(obligation.id)} type="checkbox" />}</td>
            <td className="billing-period-cell">{billingMonth(obligation.billingPeriod)}</td>
            <td><span className={`payment-plan ${paymentPlan?.toLowerCase() ?? 'unknown'}`}>{paymentPlan === 'ADVANCE' ? 'Anticipado' : paymentPlan === 'ARREARS' ? 'Vencido' : 'No definido'}</span></td>
            <td title={obligation.description}>{obligation.description}</td>
            <td>{shortDate(obligation.dueDate)}</td>
            <td className="money-cell">{quetzales(obligation.originalAmount)}</td>
            <td className="money-cell positive">{quetzales(obligation.appliedAmount)}</td>
            <td className={`money-cell ${Number(obligation.balance) > 0 ? 'pending' : ''}`}>{quetzales(obligation.balance)}</td>
            <td><span className={`obligation-status ${obligation.derivedStatus.toLowerCase()}`}>{obligationStatus[obligation.derivedStatus]}</span></td>
          </tr>})}</tbody>
        </table>
      </div>}
      {obligationsStatus === 'ready' && selectableObligations.length > 0 && <div className="obligation-selection-summary" aria-live="polite">
        <div>
          <span>Mensualidades seleccionadas</span>
          <strong>{selectedObligations.length} de {selectableObligations.length}</strong>
        </div>
        <div>
          <span>Deuda seleccionada</span>
          <strong>{quetzales(selectedDebt)}</strong>
        </div>
        <div className="obligation-selection-actions">
          <button className="ghost-button" disabled={selectedObligations.length === selectableObligations.length} onClick={selectAllObligations} type="button">Seleccionar pendientes</button>
          <button className="ghost-button" disabled={selectedObligations.length === 0} onClick={clearSelectedObligations} type="button">Limpiar selección</button>
          <button className="primary-button" disabled={selectedObligations.length === 0} onClick={prepareSelectedObligations} type="button">Preparar cobro</button>
        </div>
      </div>}
    </section>}

    {selectedCustomer && obligationsStatus === 'ready' && <section className="payment-entry-section">
      <form className="page-panel payment-form" id="payment-form" key={paymentFormVersion} onChange={invalidatePreview} onSubmit={submitPreview}>
        <div><p className="eyebrow">Preparar cobro</p><h2>Datos del pago</h2></div>
        {!obligations.some(obligation => obligation.lifecycleStatus === 'ACTIVE' && Number(obligation.balance) > 0) && <p className="advance-payment-note">Este inquilino está al día. El monto que registres quedará a su favor para el próximo cobro.</p>}
        <div className="payment-fields-grid">
          <label className="form-field"><span>Monto pagado</span><input min="0.01" name="totalAmount" onChange={event => { setPaymentAmount(event.target.value); setPreview(null); }} placeholder="0.00" required step="0.01" type="number" value={paymentAmount} /></label>
          <label className="form-field"><span>Método de pago</span><select defaultValue="CASH" name="paymentMethod"><option value="CASH">Efectivo</option><option value="BANK_TRANSFER">Transferencia bancaria</option><option value="CARD">Tarjeta</option><option value="CHECK">Cheque</option><option value="OTHER">Otro</option></select></label>
          <label className="form-field"><span>Referencia (opcional)</span><input maxLength={160} name="externalReference" placeholder="Número de boleta o transferencia" /></label>
        </div>
        <label className="form-field"><span>Observación (opcional)</span><textarea name="notes" placeholder="Detalle adicional del pago" rows={3} /></label>
        {previewStatus === 'error' && <p className="inline-form-error" role="alert">{previewError}</p>}
        <button className="primary-button" disabled={previewStatus === 'loading'} type="submit">{previewStatus === 'loading' ? 'Calculando...' : 'Ver aplicación del pago'}</button>
      </form>
    </section>}

    {selectedCustomer && <section className="page-panel payment-history-panel">
      <div className="table-header">
        <div><p className="eyebrow">Movimientos</p><h2>Historial de pagos</h2></div>
        {paymentsStatus === 'ready' && <span className="table-caption">{payments.length} pagos</span>}
      </div>
      {paymentsStatus === 'ready' && payments.length > 0 && <div className="payment-history-filters" aria-label="Filtros del historial">
        <label><span>Estado</span><select aria-label="Filtrar por estado" onChange={event => setPaymentStatusFilter(event.target.value)} value={paymentStatusFilter}><option value="ALL">Todos</option><option value="CONFIRMED">Confirmados</option><option value="VOIDED">Anulados</option><option value="DRAFT">Borradores</option></select></label>
        <label><span>Método</span><select aria-label="Filtrar por método" onChange={event => setPaymentMethodFilter(event.target.value)} value={paymentMethodFilter}><option value="ALL">Todos</option><option value="CASH">Efectivo</option><option value="BANK_TRANSFER">Transferencia</option><option value="CARD">Tarjeta</option><option value="CHECK">Cheque</option><option value="OTHER">Otro</option></select></label>
        <label><span>Desde</span><input onChange={event => setPaymentDateFrom(event.target.value)} type="date" value={paymentDateFrom} /></label>
        <label><span>Hasta</span><input onChange={event => setPaymentDateTo(event.target.value)} type="date" value={paymentDateTo} /></label>
        {hasPaymentFilters && <button className="ghost-button clear-payment-filters" onClick={clearPaymentFilters} type="button"><X size={16} /> Limpiar</button>}
      </div>}
      {paymentsStatus === 'loading' && <ViewState kind="loading" title="Cargando historial de pagos..." />}
      {paymentsStatus === 'error' && <ViewState kind="error" title="No se pudo cargar el historial" message={paymentsError} onRetry={() => { void loadPayments(selectedCustomer.id); }} />}
      {paymentsStatus === 'ready' && payments.length === 0 && <ViewState kind="empty" title="Sin pagos registrados" message="Los pagos confirmados para este inquilino aparecerán aquí." />}
      {paymentsStatus === 'ready' && payments.length > 0 && filteredPayments.length === 0 && <ViewState kind="empty" title="Sin pagos para estos filtros" message="Cambia o limpia los filtros para ver otros movimientos." />}
      {paymentsStatus === 'ready' && filteredPayments.length > 0 && <div className="table-scroll">
        <table className="data-table payment-history-table">
          <thead><tr><th className="payment-number-column">No.</th><th className="payment-date-column">Fecha</th><th className="payment-method-column">Método</th><th className="payment-amount-column">Pagó</th>{hasPaymentCredit && <th className="payment-credit-column">Crédito a favor</th>}<th className="payment-status-column">Estado</th><th className="payment-actions-column">Acciones</th></tr></thead>
          <tbody>{filteredPayments.map(payment => <tr className={payment.status === 'VOIDED' ? 'row-attention' : ''} key={payment.id}>
            <td className="payment-number-column">{payment.paymentNumber}</td>
            <td className="payment-date-column">{new Intl.DateTimeFormat('es-GT', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(payment.receivedAt))}</td>
            <td className="payment-method-column">{paymentMethodLabel[payment.paymentMethod]}</td>
            <td className="money-cell payment-amount-column">{quetzales(payment.totalAmount)}</td>
            {hasPaymentCredit && <td className="money-cell payment-credit-column">{quetzales(payment.unappliedAmount)}</td>}
            <td className="payment-status-column"><span className={`payment-record-status ${payment.status.toLowerCase()}`}>{paymentStatusLabel[payment.status]}</span></td>
            <td className="payment-actions-column"><button aria-label={`Ver pago ${payment.paymentNumber}`} className="icon-button" onClick={() => { void openPaymentDetail(payment.id); }} title="Ver detalle" type="button"><Eye size={16} /></button></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>}
    </>}

    {(paymentDetailStatus === 'loading' || paymentDetailStatus === 'error' || paymentDetail) && <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="payment-detail-title" aria-modal="true" className="modal-panel payment-detail-modal" role="dialog">
        <div className="modal-header"><div><p className="eyebrow">Comprobante</p><h2 id="payment-detail-title">Detalle del pago</h2></div><button className="ghost-button" onClick={() => { setPaymentDetail(null); setPaymentDetailStatus('ready'); }} type="button">Cerrar</button></div>
        {paymentDetailStatus === 'loading' && <ViewState kind="loading" title="Cargando detalle..." />}
        {paymentDetailStatus === 'error' && <ViewState kind="error" title="No se pudo cargar el pago" message={paymentDetailError} />}
        {paymentDetailStatus === 'ready' && paymentDetail && <>
          <div className="payment-detail-grid">
            <div><span>Número</span><strong>{paymentDetail.payment.paymentNumber}</strong></div>
            <div><span>Fecha</span><strong>{new Intl.DateTimeFormat('es-GT', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(paymentDetail.payment.receivedAt))}</strong></div>
            <div><span>Método</span><strong>{paymentMethodLabel[paymentDetail.payment.paymentMethod]}</strong></div>
            <div><span>Pagó</span><strong>{quetzales(paymentDetail.payment.totalAmount)}</strong></div>
            <div><span>Referencia</span><strong>{paymentDetail.payment.externalReference || '-'}</strong></div>
            <div><span>Estado</span><strong>{paymentStatusLabel[paymentDetail.payment.status]}</strong></div>
            <div className="payment-detail-note"><span>Observación</span><p>{paymentDetail.payment.notes || 'Sin observaciones.'}</p></div>
          </div>
          <div className="payment-detail-allocations"><h3>Aplicación por mes</h3>
            {paymentDetail.allocations.length === 0 ? <p>Este pago no se ha aplicado a obligaciones; permanece como saldo a favor.</p> : paymentDetail.allocations.map(allocation => <div key={allocation.id}><span>{billingMonth(allocation.billingPeriod)}</span><strong>{quetzales(allocation.appliedAmount)}</strong></div>)}
          </div>
          {canVoidPayments && paymentDetail.payment.status === 'CONFIRMED' && <button className="danger-button payment-void-button" onClick={() => requestPaymentVoid(paymentDetail.payment)} type="button"><Ban size={17} /> Anular pago</button>}
        </>}
      </section>
    </div>}

    {voidTarget && <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="void-payment-title" aria-modal="true" className="modal-panel void-payment-modal" role="dialog">
        <div className="modal-header"><div><p className="eyebrow">Acción administrativa</p><h2 id="void-payment-title">Anular pago No. {voidTarget.payment.paymentNumber}</h2></div><button className="ghost-button" disabled={voidingPayment} onClick={() => setVoidTarget(null)} type="button">Cerrar</button></div>
        <p>Esta acción devolverá los saldos aplicados a las deudas. El pago permanecerá visible como anulado.</p>
        <form className="payment-void-form" onSubmit={submitPaymentVoid}>
          <label className="form-field"><span>Motivo de anulación</span><textarea maxLength={500} name="reason" placeholder="Explica por qué se anula este pago" required rows={4} /></label>
          <p className="confirm-payment-warning">La anulación no se puede deshacer. Si corresponde, deberá registrarse un pago nuevo.</p>
          <div className="form-actions"><button className="danger-button" disabled={voidingPayment} type="submit">{voidingPayment ? 'Anulando...' : 'Confirmar anulación'}</button><button className="ghost-button" disabled={voidingPayment} onClick={() => setVoidTarget(null)} type="button">Cancelar</button></div>
        </form>
      </section>
    </div>}

    {confirmingPayment && preview && preparedPayment && selectedCustomer && <div className="modal-backdrop" role="presentation">
      <section aria-labelledby="confirm-payment-title" aria-modal="true" className="modal-panel payment-preview-modal" role="dialog">
        <div className="modal-header">
          <div><p className="eyebrow">Vista previa</p><h2 id="confirm-payment-title">Distribución del pago</h2></div>
          <button className="ghost-button" disabled={savingPayment} onClick={closePaymentPreview} type="button">Cerrar</button>
        </div>
        <p className="preview-explanation">El pago de <strong>{quetzales(preview.totalAmount)}</strong> para <strong>{selectedCustomer.legalName}</strong> {preview.allocations.length > 0 ? 'se distribuirá así:' : 'quedará completo como saldo a favor.'}</p>
        {preview.allocations.length > 0 && <div className="preview-list payment-preview-scroll">
          {preview.allocations.map(allocation => <div className="payment-allocation-row" key={allocation.obligationId}>
            <strong>{billingMonth(allocation.billingPeriod)}</strong>
            <div><span>Deuda antes</span><strong>{quetzales(allocation.balanceBefore)}</strong></div>
            <div className="allocation-applied"><span>Se abonará</span><strong>{quetzales(allocation.appliedAmount)}</strong></div>
            <div><span>Quedará pendiente</span><strong>{quetzales(allocation.balanceAfter)}</strong></div>
          </div>)}
        </div>}
        {(preview.allocations.length > 1 || Number(preview.unappliedAmount) > 0) && <div className="payment-preview-totals">
          {preview.allocations.length > 1 && <div><span>Abono entre todos los meses</span><strong>{quetzales(preview.totalApplied)}</strong></div>}
          {Number(preview.unappliedAmount) > 0 && <div><span>Quedará para el próximo cobro</span><strong>{quetzales(preview.unappliedAmount)}</strong></div>}
        </div>}
        <p className="confirm-payment-warning">Una vez confirmado, el pago no se edita directamente. Si existe un error deberá anularse.</p>
        <div className="form-actions">
          <button className="primary-button" disabled={savingPayment} onClick={() => { void confirmPayment(); }} type="button">{savingPayment ? 'Registrando...' : 'Confirmar y registrar pago'}</button>
          <button className="ghost-button" disabled={savingPayment} onClick={closePaymentPreview} type="button">Volver</button>
        </div>
      </section>
    </div>}
  </div>;
}
