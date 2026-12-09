import { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';

type Notice = { paymentId: string; amount: string; occurredAt: string; collectorName: string | null };
const dateFormat = new Intl.DateTimeFormat('es-GT', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guatemala',
});

export function CrossCollectionNotices({ userId }: { userId: string }) {
  const storageKey = `lubriparqueo:cross-collection-read:${userId}`;
  const [read, setRead] = useState(() => new Set((localStorage.getItem(storageKey) ?? '').split(',').filter(Boolean)));
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<Notice[]>('/api/v1/billing/cross-collection-notices', {
      signal: controller.signal,
    }).then(setNotices, () => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  function markRead(paymentId: string) {
    const next = new Set(read).add(paymentId);
    localStorage.setItem(storageKey, [...next].slice(-100).join(','));
    setRead(next);
  }

  return <section className="page-panel">
    <h2>Avisos de cobros cruzados</h2>
    {failed ? <p role="alert">No se pudieron cargar los avisos.</p>
      : !notices ? <p role="status">Cargando avisos…</p>
      : notices.length === 0 ? <p>Sin avisos de cobros cruzados.</p>
      : <ul>{notices.map(notice => <li key={notice.paymentId}>
        <p>Q {notice.amount} · {notice.collectorName ?? 'Cobrador sin nombre'}</p>
        <time dateTime={notice.occurredAt}>{dateFormat.format(new Date(notice.occurredAt))}</time>
        {read.has(notice.paymentId) ? <p>Leído</p> :
          <button className="ghost-button" onClick={() => markRead(notice.paymentId)} type="button">Marcar como leído</button>}
      </li>)}</ul>}
  </section>;
}
