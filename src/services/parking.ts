import { apiRequest } from './api';

export type ParkingSpace = {
  id: string;
  code: string;
  name: string | null;
  supportedVehicleType: 'ANY' | 'CAR' | 'TRUCK' | 'MOTORCYCLE' | 'OTHER';
  spaceMode: 'TEMPORARY' | 'MONTHLY' | 'MIXED';
  status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE' | 'INACTIVE';
  description: string | null;
};

export type Vehicle = {
  id: string;
  plate: string;
  normalizedPlate: string;
  vehicleType: 'CAR' | 'TRUCK' | 'MOTORCYCLE' | 'OTHER';
  color: string | null;
  make: string | null;
  model: string | null;
  isActive: boolean;
};

export type ParkingSession = {
  id: string;
  ticketNumber: number;
  vehicleId: string;
  tariffProfileId: string | null;
  parkingSpaceId: string | null;
  entryAt: string;
  exitAt: string | null;
  durationMinutes: number | null;
  totalAmount: string | null;
  currencyCode: string;
  status: 'ACTIVE' | 'CLOSED' | 'CANCELLED';
};

type Paginated<T> = {
  items: T[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

type SessionList = { items: ParkingSession[]; total: number };

export function listParkingSpaces(signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100' });
  return apiRequest<Paginated<ParkingSpace>>(`/api/v1/parking-spaces?${query}`, { signal });
}

export function listVehicles(signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100', isActive: 'true' });
  return apiRequest<Paginated<Vehicle>>(`/api/v1/vehicles?${query}`, { signal });
}

export function listActiveParkingSessions(signal?: AbortSignal) {
  const query = new URLSearchParams({ page: '1', pageSize: '100', status: 'ACTIVE' });
  return apiRequest<SessionList>(`/api/v1/parking-sessions?${query}`, { signal });
}
