import { useCallback, useEffect, useState } from 'react';
import { CURRENCIES, CURRENCY_LIST } from '@shared/currencies.js';
import { ratesApi } from '../api.js';

const RATE_CURRENCIES = CURRENCY_LIST.filter((code) => code !== CURRENCIES.GBP);

function formatRate(value) {
  return Number(value).toFixed(8).replace(/\.?0+$/, '') || '0';
}

export default function RatesPage() {
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [currency, setCurrency] = useState('USD');
  const [rateToGbp, setRateToGbp] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');

  const load = useCallback(async () => {
    const data = await ratesApi.list();
    setRates(data.rates.filter((rate) => rate.currency !== CURRENCIES.GBP));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await load();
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
  }, [load]);

  function resetForm() {
    setEditingId(null);
    setCurrency('USD');
    setRateToGbp('');
    setEffectiveDate('');
  }

  function fillFromRow(rate) {
    setEditingId(rate.id);
    setCurrency(rate.currency);
    setRateToGbp(String(rate.rateToGbp));
    setEffectiveDate(rate.effectiveDate);
    setMessage('');
    setError('');
  }

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        currency,
        rateToGbp: Number(rateToGbp),
        effectiveDate,
      };
      if (editingId) {
        await ratesApi.update(editingId, {
          rateToGbp: payload.rateToGbp,
          effectiveDate: payload.effectiveDate,
        });
        setMessage('Курс обновлён');
      } else {
        await ratesApi.create(payload);
        setMessage('Курс сохранён');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(rate) {
    if (!window.confirm(`Удалить курс ${rate.currency} от ${rate.effectiveDate}?`)) {
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await ratesApi.remove(rate.id);
      if (editingId === rate.id) {
        resetForm();
      }
      setMessage('Курс удалён');
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p className="text-slate-600">Загрузка…</p>;
  }

  return (
    <div className="space-y-8">
      <h2 className="text-2xl font-semibold tracking-tight">Курсы валют к GBP</h2>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700">{message}</p> : null}

      <section className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <form
          onSubmit={onSubmit}
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
        >
          <h3 className="text-lg font-medium">{editingId ? 'Изменить курс' : 'Добавить курс'}</h3>
          <label className="block">
            <span className="mb-1 block text-sm text-slate-600">Валюта</span>
            <select
              value={currency}
              disabled={Boolean(editingId)}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 disabled:bg-slate-50"
            >
              {RATE_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-slate-600">Курс к GBP</span>
            <input
              required
              type="number"
              min="0.00000001"
              step="any"
              value={rateToGbp}
              onChange={(e) => setRateToGbp(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-slate-600">Дата начала действия</span>
            <input
              required
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-slate-900 px-4 py-2 text-white hover:bg-slate-800 disabled:opacity-60"
            >
              Сохранить
            </button>
            {editingId ? (
              <button
                type="button"
                disabled={busy}
                onClick={resetForm}
                className="rounded border border-slate-300 px-4 py-2 hover:bg-slate-50 disabled:opacity-60"
              >
                Отмена
              </button>
            ) : null}
          </div>
        </form>

        <aside className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">Как выбирается курс</p>
          <p className="mt-2">
            Для расхода берётся последний курс с датой не позже даты траты. Для GBP в расчёте
            всегда используется курс 1.
          </p>
        </aside>
      </section>

      <section>
        <h3 className="mb-3 text-lg font-medium">Текущие записи</h3>
        {rates.length === 0 ? (
          <p className="text-slate-600">Курсов пока нет.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Дата</th>
                  <th className="px-3 py-2 font-medium">Валюта</th>
                  <th className="px-3 py-2 font-medium">Курс к GBP</th>
                  <th className="px-3 py-2 font-medium">Действия</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((rate) => (
                  <tr key={rate.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">{rate.effectiveDate}</td>
                    <td className="px-3 py-2">{rate.currency}</td>
                    <td className="px-3 py-2">{formatRate(rate.rateToGbp)}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => fillFromRow(rate)}
                          className="text-slate-800 underline disabled:opacity-60"
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onDelete(rate)}
                          className="text-red-700 underline disabled:opacity-60"
                        >
                          Удалить
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
