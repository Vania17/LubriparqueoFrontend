import { apiRequest } from './api';

export type PaymentSchedule = 'ADVANCE' | 'ARREARS';
export type LeaseStatus = 'DRAFT' | 'ACTIVE' | 'ENDED' | 'CANCELLED';

export type LeaseContract = {
  id: string;
  contractNumber: string;
  customerId: string;
  rentalUnitId: string;
  startDate: string;
  endDate: string | null;
  paymentSchedule: PaymentSchedule;
  billingDay: number;
  monthlyAmount: string;
  currencyCode: string;
  status: LeaseStatus;
  notes: string | null;
};

export type RentalUnit = {
  id: string;
  code: string;
  name: string;
  status: 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE' | 'INACTIVE';
};

export type ContractInput = {
  contractNumber: string;
  customerId: string;
  rentalUnitId: string;
  startDate: string;
  paymentSchedule: PaymentSchedule;
  billingDay: number;
  monthlyAmount: string;
};

type Paginated<T> = {
  items: T[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export function listCustomerContracts(customerId: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100', customerId });
  return apiRequest<Paginated<LeaseContract>>(`/api/v1/lease-contracts?${query}`, { signal });
}

export function listRentalUnits(signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100' });
  return apiRequest<Paginated<RentalUnit>>(`/api/v1/rental-units?${query}`, { signal });
}

export function createLeaseContract(input: ContractInput) {
  return apiRequest<LeaseContract>('/api/v1/lease-contracts', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function updateLeaseContract(id: string, input: Omit<ContractInput, 'contractNumber' | 'customerId'>) {
  return apiRequest<LeaseContract>(`/api/v1/lease-contracts/${id}`, {
    method: 'PATCH', body: JSON.stringify(input),
  });
}

export function activateLeaseContract(id: string) {
  return apiRequest<LeaseContract>(`/api/v1/lease-contracts/${id}/activate`, { method: 'POST' });
}
