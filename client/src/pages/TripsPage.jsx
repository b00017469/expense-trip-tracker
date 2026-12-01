import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { reportsApi } from '../api.js';
import { statusLabel } from '../statusLabels.js';

export default function TripsPage() {
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await reportsApi.list();
        if (!cancelled) {
          setReports(data.reports);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return <p className="text-slate-600">Загрузка…</p>;
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="text-2xl font-semibold tracking-tight">Мои командировки</h2>
        <Link
          to="/trips/new"
          className="rounded bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-800"
        >
          Новая командировка
        </Link>
      </div>
      {error ? <p className="mb-4 text-sm text-red-600">{error}</p> : null}
      {reports.length === 0 ? (
        <p className="text-slate-600">Пока нет командировок.</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {reports.map((report) => (
            <li key={report.id}>
              <Link
                to={`/reports/${report.id}`}
                className="flex flex-col gap-1 px-4 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{report.trip.title}</p>
                  <p className="text-sm text-slate-600">{report.trip.destination}</p>
                </div>
                <span className="text-sm text-slate-700">{statusLabel(report.status)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
