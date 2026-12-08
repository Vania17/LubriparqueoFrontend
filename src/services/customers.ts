import { apiRequest } from './api';

export type Customer = {
  id: string;
  customerType: 'PERSON' | 'COMPANY';
  legalName: string;
  tradeName: string | null;
  taxId: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CustomerInput = {
  customerType: 'PERSON' | 'COMPANY';
  legalName: string;
  tradeName?: string;
  taxId?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
};

export type CustomerAssignment = {
  id: string;
  customerId: string;
  assignedUserId: string;
  assignedUsername: string | null;
  assignedUserFullName: string | null;
  assignedBy: string;
  assignedByUsername: string | null;
  validFrom: string;
  validTo: string | null;
  status: 'ACTIVE' | 'ENDED' | 'CANCELLED';
  notes: string | null;
};

export type CustomerDetail = Customer & {
  currentAssignment: CustomerAssignment | null;
};

export type GuardianUser = {
  id: string;
  username: string;
  fullName: string;
  status: 'ACTIVE' | 'INACTIVE' | 'BLOCKED';
  roles: string[];
};

type CustomerListResponse = {
  items: Customer[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export function listCustomers(search = '', signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100' });
  if (search.trim()) query.set('search', search.trim());
  return apiRequest<CustomerListResponse>(`/api/v1/customers?${query}`, { signal });
}

export function createCustomer(input: CustomerInput) {
  return apiRequest<Customer>('/api/v1/customers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getCustomer(id: string, signal?: AbortSignal) {
  return apiRequest<CustomerDetail>(`/api/v1/customers/${id}`, { signal });
}

export function listCustomerAssignments(customerId: string, signal?: AbortSignal) {
  return apiRequest<CustomerAssignment[]>(`/api/v1/customers/${customerId}/assignments`, { signal });
}

export async function listGuardians(signal?: AbortSignal) {
  const query = new URLSearchParams({
    page: '1', pageSize: '100', status: 'ACTIVE', roleCode: 'GUARDIAN_AUTHORIZED',
  });
  const response = await apiRequest<{
    items: GuardianUser[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }>(`/api/v1/users?${query}`, { signal });
  return response.items;
}

export function assignCustomer(customerId: string, assignedUserId: string) {
  return apiRequest<CustomerAssignment>(`/api/v1/customers/${customerId}/assignments`, {
    method: 'POST', body: JSON.stringify({ assignedUserId }),
  });
}

export function reassignCustomer(customerId: string, assignedUserId: string) {
  return apiRequest<CustomerAssignment>(`/api/v1/customers/${customerId}/assignments/reassign`, {
    method: 'POST', body: JSON.stringify({ assignedUserId }),
  });
}

export function updateCustomer(id: string, input: CustomerInput) {
  const editableFields = {
    legalName: input.legalName,
    tradeName: input.tradeName ?? null,
    taxId: input.taxId ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    address: input.address ?? null,
    notes: input.notes ?? null,
  };
  return apiRequest<Customer>(`/api/v1/customers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(editableFields),
  });
}

export function setCustomerActive(id: string, isActive: boolean) {
  return apiRequest<Customer>(`/api/v1/customers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}
