import { apiRequest } from './api';

export type BillingSummary = {
  originalAmount: string;
  appliedAmount: string;
  balance: string;
  creditAvailable: string;
  counts: Record<string, number>;
};

export type BillingObligation = {
  paymentSchedule?: 'ADVANCE' | 'ARREARS' | null;
  id: string;
  customerId: string;
  billingPeriod: string;
  sourceType: 'LEASE' | 'PARKING_SUBSCRIPTION';
  sourceId: string;
  description: string;
  originalAmount: string;
  appliedAmount: string;
  balance: string;
  currencyCode: string;
  dueDate: string;
  lifecycleStatus: 'ACTIVE' | 'CANCELLED';
  derivedStatus: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BillingObligationsResponse = {
  items: BillingObligation[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'CHECK' | 'OTHER';

export type PaymentPreviewInput = {
  crossCollection?: true;
  totalAmount: string;
  paymentMethod: PaymentMethod;
  externalReference?: string;
  notes?: string;
  selectedObligationIds: string[];
  clientOccurredAt?: string;
};

export type PlannedAllocation = {
  obligationId: string;
  billingPeriod: string;
  balanceBefore: string;
  appliedAmount: string;
  balanceAfter: string;
};

export type PaymentPreview = {
  totalAmount: string;
  totalApplied: string;
  unappliedAmount: string;
  allocations: PlannedAllocation[];
};

export type PaymentRecord = {
  id: string;
  paymentNumber: string;
  customerId: string;
  receivedAt: string;
  totalAmount: string;
  appliedAmount: string;
  unappliedAmount: string;
  currencyCode: string;
  paymentMethod: PaymentMethod;
  externalReference: string | null;
  notes: string | null;
  sourceChannel: string;
  status: 'DRAFT' | 'CONFIRMED' | 'VOIDED';
  receivedBy: string;
  confirmedAt?: string | null;
  voidedBy?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
};

export type PaymentAllocation = {
  id: string;
  paymentId: string;
  obligationId: string;
  billingPeriod: string;
  originalAmount: string;
  appliedAmount: string;
  status: 'ACTIVE' | 'REVERSED';
  appliedBy?: string | null;
  applicationOrigin?: 'USER' | 'SYSTEM';
  appliedAt?: string;
  reversedBy?: string | null;
  reversedAt?: string | null;
  reversalReason?: string | null;
};

export type PaymentResult = {
  payment: PaymentRecord;
  allocations: PaymentAllocation[];
  totalApplied: string;
  unappliedAmount: string;
};

export type PaymentsResponse = {
  items: PaymentRecord[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export type PaymentVoidResult = {
  payment: PaymentRecord;
  allocationsReversed: boolean;
};

export function getBillingSummary(customerId: string, signal?: AbortSignal) {
  return apiRequest<BillingSummary>(`/api/v1/customers/${customerId}/billing-summary`, { signal });
}

export function listBillingObligations(customerId: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100' });
  return apiRequest<BillingObligationsResponse>(`/api/v1/customers/${customerId}/obligations?${query}`, { signal });
}

export function previewPayment(customerId: string, input: PaymentPreviewInput) {
  return apiRequest<PaymentPreview>(`/api/v1/customers/${customerId}/payments/preview`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function registerPayment(customerId: string, input: PaymentPreviewInput, idempotencyKey: string) {
  return apiRequest<PaymentResult>(`/api/v1/customers/${customerId}/payments`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey, 'X-Client-Channel': 'WEB' },
    body: JSON.stringify(input),
  });
}

export function listCustomerPayments(customerId: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100' });
  return apiRequest<PaymentsResponse>(`/api/v1/customers/${customerId}/payments?${query}`, { signal });
}

export function getPaymentDetail(paymentId: string, signal?: AbortSignal) {
  return apiRequest<PaymentResult>(`/api/v1/customer-payments/${paymentId}`, { signal });
}

export function voidPayment(paymentId: string, reason: string, idempotencyKey: string) {
  return apiRequest<PaymentVoidResult>(`/api/v1/customer-payments/${paymentId}/void`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey, 'X-Client-Channel': 'WEB' },
    body: JSON.stringify({ reason }),
  });
}
