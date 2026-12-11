import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { ParkingSpace, Vehicle } from '../services/parking';

type Subscription = {
  id: string; subscriptionNumber: string; parkingSpaceId: string | null;
  vehicleId: string | null; monthlyAmount: string; status: string;
};

export function ParkingSubscriptions({ spaces, vehicles }: { spaces: ParkingSpace[]; vehicles: Vehicle[] }) {
  const [items, setItems] = useState<Subscription[] | null>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<{ items: Subscription[]; pagination: { totalPages: number } }>(
      `/api/v1/parking-subscriptions?page=${page}&pageSize=20`, { signal: controller.signal },
    ).then(result => {
      setItems(result.items);
      setTotalPages(result.pagination.totalPages);
    }, (failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [page]);
  return <section className="page-panel">
    <h2>Parqueo mensual</h2>
    {error ? <p role="alert">{error}</p> : !items ? <p role="status">Cargando suscripciones…</p> :
      items.length === 0 ? <p>Sin suscripciones registradas.</p> : <>
        <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Referencia</th><th>Espacio</th><th>Placa</th><th>Mensualidad</th><th>Estado</th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <td>{item.subscriptionNumber}</td>
            <td>{spaces.find(space => space.id === item.parkingSpaceId)?.code ?? '—'}</td>
            <td>{vehicles.find(vehicle => vehicle.id === item.vehicleId)?.plate ?? '—'}</td>
            <td>Q {item.monthlyAmount}</td>
            <td>{{ ACTIVE: 'Activa', DRAFT: 'Borrador', ENDED: 'Finalizada', CANCELLED: 'Cancelada' }[item.status] ?? item.status}</td>
          </tr>)}</tbody>
        </table></div>
        {totalPages > 1 && <div className="form-actions">
          <button className="ghost-button" disabled={page <= 1} onClick={() => { setItems(null); setPage(page - 1); }}>Anterior</button>
          <span>{page} / {totalPages}</span>
          <button className="ghost-button" disabled={page >= totalPages} onClick={() => { setItems(null); setPage(page + 1); }}>Siguiente</button>
        </div>}
      </>}
  </section>;
}
