import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { reportsApi } from '../api.js';
import { statusLabel } from '../statusLabels.js';

export default function InboxPage() {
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
      <h2 className="mb-6 text-2xl font-semibold tracking-tight">
        Отчёты: на проверке, уточнение, утверждённые
      </h2>
      {error ? <p className="mb-4 text-sm text-red-600">{error}</p> : null}
      {reports.length === 0 ? (
        <p className="text-slate-600">
          Нет отчётов со статусом «На проверке», «Нужны уточнения» или «Утверждён».
        </p>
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
                  <p className="text-sm text-slate-600">
                    {report.employee.fullName} · {report.trip.destination}
                  </p>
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
