import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { SummaryCard } from '../components/SummaryCard';
import { ParkingOperations } from '../components/ParkingOperations';
import { ParkingSubscriptions } from '../components/ParkingSubscriptions';
import { ParkingDailyClosures } from '../components/ParkingDailyClosures';
import { ViewState } from '../components/ViewState';
import {
  listActiveParkingSessions,
  listParkingSpaces,
  listVehicles,
  type ParkingSession,
  type ParkingSpace,
  type Vehicle,
} from '../services/parking';

type LoadStatus = 'loading' | 'ready' | 'error';

const spaceModeLabel = { TEMPORARY: 'Temporal', MONTHLY: 'Mensual', MIXED: 'Mixto' } as const;
const vehicleTypeLabel = {
  CAR: 'Automovil', TRUCK: 'Camion', MOTORCYCLE: 'Motocicleta', OTHER: 'Otro',
} as const;

function entryTime(value: string) {
  return new Intl.DateTimeFormat('es-GT', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

export function ParqueoPage() {
  const [spaces, setSpaces] = useState<ParkingSpace[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [sessions, setSessions] = useState<ParkingSession[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState('');

  const loadParking = useCallback(async (signal?: AbortSignal) => {
    setStatus('loading');
    setError('');
    try {
      const [spaceResponse, vehicleResponse, sessionResponse] = await Promise.all([
        listParkingSpaces(signal), listVehicles(signal), listActiveParkingSessions(signal),
      ]);
      setSpaces(spaceResponse.items);
      setVehicles(vehicleResponse.items);
      setSessions(sessionResponse.items);
      setStatus('ready');
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el control de parqueo.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadParking(controller.signal);
    return () => controller.abort();
  }, [loadParking]);

  const vehicleById = useMemo(() => new Map(vehicles.map(vehicle => [vehicle.id, vehicle])), [vehicles]);
  const spaceById = useMemo(() => new Map(spaces.map(space => [space.id, space])), [spaces]);
  const occupiedSpaceIds = useMemo(() => new Set(sessions.flatMap(session =>
    session.parkingSpaceId ? [session.parkingSpaceId] : [])), [sessions]);
  const operativeSpaces = spaces.filter(space => space.status !== 'INACTIVE');
  const occupiedSpaces = operativeSpaces.filter(space =>
    space.status === 'RESERVED' || occupiedSpaceIds.has(space.id)).length;
  const unavailableSpaces = operativeSpaces.filter(space => space.status === 'MAINTENANCE').length;
  const freeSpaces = Math.max(operativeSpaces.length - occupiedSpaces - unavailableSpaces, 0);
  const occupancy = operativeSpaces.length === 0 ? 0 : Math.round((occupiedSpaces / operativeSpaces.length) * 100);

  return <div className="module-grid">
    <section className="page-panel page-heading parking-heading">
      <div>
        <p className="eyebrow">Operacion diaria</p>
        <h2>Control de parqueo</h2>
        <p>Consulta los espacios y vehiculos que se encuentran dentro actualmente.</p>
      </div>
      <button className="ghost-button" disabled={status === 'loading'} onClick={() => { void loadParking(); }} type="button">
        <RefreshCw size={17} /> Actualizar
      </button>
    </section>

    <ParkingOperations sessions={sessions} spaces={spaces} refresh={() => { void loadParking(); }} />
    <ParkingSubscriptions spaces={spaces} vehicles={vehicles} />
    <ParkingDailyClosures />
    {status === 'loading' && <section className="page-panel"><ViewState kind="loading" title="Cargando parqueo..." /></section>}
    {status === 'error' && <section className="page-panel"><ViewState kind="error" title="No se pudo cargar el parqueo" message={error} onRetry={() => { void loadParking(); }} /></section>}

    {status === 'ready' && <>
      <section className="summary-grid compact" aria-label="Resumen de parqueo">
        <SummaryCard helper="Capacidad operativa" label="Espacios" value={String(operativeSpaces.length)} />
        <SummaryCard helper="Reservados o en uso" label="Ocupados" tone="good" value={String(occupiedSpaces)} />
        <SummaryCard helper="Disponibles ahora" label="Libres" value={String(freeSpaces)} />
        <SummaryCard helper={unavailableSpaces ? `${unavailableSpaces} en mantenimiento` : 'Sin espacios en mantenimiento'} label="Ocupacion" tone="warning" value={`${occupancy}%`} />
      </section>

      <section className="parking-grid">
        <article className="page-panel">
          <div className="table-header"><div><p className="eyebrow">Capacidad</p><h2>Espacios</h2></div><span className="table-caption">{spaces.length} registrados</span></div>
          {spaces.length === 0 ? <ViewState kind="empty" title="Sin espacios registrados" message="Los espacios creados en el catalogo apareceran aqui." /> : <div className="parking-list">
            {spaces.map(space => {
              const isOccupied = space.status === 'RESERVED' || occupiedSpaceIds.has(space.id);
              const state = space.status === 'MAINTENANCE' ? 'Mantenimiento' : space.status === 'INACTIVE' ? 'Inactivo' : isOccupied ? 'Ocupado' : 'Libre';
              return <div className="parking-card" key={space.id}>
                <div><strong>{space.code}</strong><span>{space.name || 'Sin nombre'}</span></div>
                <div><span>{spaceModeLabel[space.spaceMode]}</span><small>{space.supportedVehicleType === 'ANY' ? 'Cualquier vehiculo' : vehicleTypeLabel[space.supportedVehicleType]}</small></div>
                <span className={`parking-state ${isOccupied ? 'busy' : 'open'}`}>{state}</span>
              </div>;
            })}
          </div>}
        </article>

        <article className="page-panel">
          <div className="table-header"><div><p className="eyebrow">Temporal</p><h2>Vehiculos dentro</h2></div><span className="table-caption">{sessions.length} activos</span></div>
          {sessions.length === 0 ? <ViewState kind="empty" title="No hay vehiculos dentro" message="Las entradas temporales activas apareceran aqui." /> : <div className="table-scroll simple-table">
            <table className="data-table temporary-table">
              <thead><tr><th>Ticket</th><th>Placa</th><th>Tipo</th><th>Entrada</th><th>Espacio</th><th>Estado</th></tr></thead>
              <tbody>{sessions.map(session => {
                const vehicle = vehicleById.get(session.vehicleId);
                const space = session.parkingSpaceId ? spaceById.get(session.parkingSpaceId) : undefined;
                return <tr key={session.id}>
                  <td>#{session.ticketNumber}</td>
                  <td>{vehicle?.plate ?? 'No disponible'}</td>
                  <td>{vehicle ? vehicleTypeLabel[vehicle.vehicleType] : '-'}</td>
                  <td>{entryTime(session.entryAt)}</td>
                  <td>{space?.code ?? 'Sin asignar'}</td>
                  <td><span className="parking-state busy">Dentro</span></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
        </article>
      </section>
    </>}
  </div>;
}
