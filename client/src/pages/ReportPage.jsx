import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CURRENCY_LIST } from '@shared/currencies.js';
import { REPORT_STATUSES } from '@shared/reportStatuses.js';
import { ROLES } from '@shared/roles.js';
import { reportsApi } from '../api.js';
import { useAuth } from '../auth.jsx';
import { statusLabel } from '../statusLabels.js';

const EDITABLE = new Set([
  REPORT_STATUSES.DRAFT,
  REPORT_STATUSES.CLARIFICATION_REQUESTED,
]);

function formatMoney(value) {
  return Number(value).toFixed(2);
}

function formatDateTime(value) {
  if (!value) {
    return '';
  }
  return new Date(value).toLocaleString('ru-RU');
}

const emptyExpenseForm = {
  description: '',
  amount: '',
  currency: 'GBP',
  expenseDate: '',
  receipt: null,
};

export default function ReportPage() {
  const { reportId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState(emptyExpenseForm);
  const [editingId, setEditingId] = useState(null);
  const [clarificationBody, setClarificationBody] = useState('');

  const load = useCallback(async () => {
    setError('');
    const data = await reportsApi.get(reportId);
    setReport(data.report);
  }, [reportId]);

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

  async function runAction(action) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(expense) {
    setEditingId(expense.id);
    setForm({
      description: expense.description,
      amount: String(expense.amount),
      currency: expense.currency,
      expenseDate: expense.expenseDate,
      receipt: null,
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyExpenseForm);
  }

  function buildFormData() {
    const formData = new FormData();
    formData.append('description', form.description);
    formData.append('amount', form.amount);
    formData.append('currency', form.currency);
    formData.append('expenseDate', form.expenseDate);
    if (form.receipt) {
      formData.append('receipt', form.receipt);
    }
    return formData;
  }

  async function onSubmitExpense(event) {
    event.preventDefault();
    const formData = buildFormData();
    await runAction(async () => {
      if (editingId) {
        await reportsApi.updateExpense(reportId, editingId, formData);
        setMessage('Расход обновлён');
      } else {
        await reportsApi.addExpense(reportId, formData);
        setMessage('Расход добавлен');
      }
      cancelEdit();
    });
  }

  if (loading) {
    return <p className="text-slate-600">Загрузка…</p>;
  }

  if (!report) {
    return (
      <div>
        <p className="text-red-600">{error || 'Отчёт не найден'}</p>
        <Link to="/" className="mt-4 inline-block text-sm text-slate-600 hover:text-slate-900">
          На главную
        </Link>
      </div>
    );
  }

  const isEmployee = user.role === ROLES.EMPLOYEE;
  const isAccountant = user.role === ROLES.ACCOUNTANT;
  const canEditExpenses = isEmployee && EDITABLE.has(report.status);
  const canSubmit = canEditExpenses;
  const canDeleteReport = isEmployee && report.status === REPORT_STATUSES.DRAFT;
  const canReview = isAccountant && report.status === REPORT_STATUSES.SUBMITTED;
  const backTo = isAccountant ? '/inbox' : '/trips';

  async function onDeleteReport() {
    if (!window.confirm('Удалить черновик отчёта? Это действие нельзя отменить.')) {
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await reportsApi.remove(reportId);
      navigate('/trips');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to={backTo} className="text-sm text-slate-600 hover:text-slate-900">
            ← Назад
          </Link>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">{report.trip.title}</h2>
          <p className="text-slate-600">
            {report.trip.destination} · {report.trip.startDate} — {report.trip.endDate}
          </p>
          <p className="mt-1 text-sm">
            Статус: <span className="font-medium">{statusLabel(report.status)}</span>
          </p>
          <p className="text-sm text-slate-600">Сотрудник: {report.employee.fullName}</p>
          {canDeleteReport ? (
            <button
              type="button"
              disabled={busy}
              onClick={onDeleteReport}
              className="mt-3 rounded border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              Удалить отчёт
            </button>
          ) : null}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-right">
          <p className="text-sm text-slate-600">Итого GBP</p>
          <p className="text-xl font-semibold">{formatMoney(report.totals.amountGbp)}</p>
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700">{message}</p> : null}

      <section>
        <h3 className="mb-3 text-lg font-medium">Расходы</h3>
        {report.expenses.length === 0 ? (
          <p className="text-slate-600">Расходов пока нет.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">Дата</th>
                  <th className="px-3 py-2 font-medium">Описание</th>
                  <th className="px-3 py-2 font-medium">Сумма</th>
                  <th className="px-3 py-2 font-medium">GBP</th>
                  <th className="px-3 py-2 font-medium">Чек</th>
                  {canEditExpenses ? <th className="px-3 py-2 font-medium">Действия</th> : null}
                </tr>
              </thead>
              <tbody>
                {report.expenses.map((expense) => (
                  <tr key={expense.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">{expense.expenseDate}</td>
                    <td className="px-3 py-2">{expense.description}</td>
                    <td className="px-3 py-2">
                      {formatMoney(expense.amount)} {expense.currency}
                    </td>
                    <td className="px-3 py-2">{formatMoney(expense.amountGbp)}</td>
                    <td className="px-3 py-2">
                      {expense.hasReceipt ? (
                        <a
                          href={`/api/reports/${report.id}/expenses/${expense.id}/receipt`}
                          className="text-slate-800 underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Открыть
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    {canEditExpenses ? (
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => startEdit(expense)}
                            className="text-slate-800 underline disabled:opacity-60"
                          >
                            Изменить
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await reportsApi.deleteExpense(reportId, expense.id);
                                if (editingId === expense.id) {
                                  cancelEdit();
                                }
                                setMessage('Расход удалён');
                              })
                            }
                            className="text-red-700 underline disabled:opacity-60"
                          >
                            Удалить
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {report.totals.byCurrency.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-3 text-sm text-slate-600">
            {report.totals.byCurrency.map((item) => (
              <li key={item.currency}>
                {item.currency}: {formatMoney(item.amount)}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {canEditExpenses ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-3 text-lg font-medium">
            {editingId ? 'Изменить расход' : 'Добавить расход'}
          </h3>
          <form onSubmit={onSubmitExpense} className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm text-slate-600">Описание</span>
              <input
                required
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                className="w-full rounded border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600">Сумма</span>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                className="w-full rounded border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600">Валюта</span>
              <select
                value={form.currency}
                onChange={(e) => setForm((prev) => ({ ...prev, currency: e.target.value }))}
                className="w-full rounded border border-slate-300 px-3 py-2"
              >
                {CURRENCY_LIST.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600">Дата</span>
              <input
                required
                type="date"
                value={form.expenseDate}
                onChange={(e) => setForm((prev) => ({ ...prev, expenseDate: e.target.value }))}
                className="w-full rounded border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600">
                Чек (JPEG/PNG/PDF){editingId ? ', опционально' : ''}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, receipt: e.target.files?.[0] || null }))
                }
                className="w-full text-sm"
              />
            </label>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded bg-slate-900 px-4 py-2 text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {editingId ? 'Сохранить' : 'Добавить'}
              </button>
              {editingId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={cancelEdit}
                  className="rounded border border-slate-300 px-4 py-2 hover:bg-slate-50 disabled:opacity-60"
                >
                  Отмена
                </button>
              ) : null}
            </div>
          </form>
        </section>
      ) : null}

      {canSubmit ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            runAction(async () => {
              await reportsApi.submit(reportId);
              setMessage('Отчёт отправлен');
            })
          }
          className="rounded bg-emerald-700 px-4 py-2 text-white hover:bg-emerald-600 disabled:opacity-60"
        >
          {report.status === REPORT_STATUSES.CLARIFICATION_REQUESTED
            ? 'Отправить повторно'
            : 'Отправить отчёт'}
        </button>
      ) : null}

      <section>
        <h3 className="mb-3 text-lg font-medium">Комментарии</h3>
        {report.comments.length === 0 ? (
          <p className="text-slate-600">Замечаний пока нет.</p>
        ) : (
          <ul className="space-y-3">
            {report.comments.map((comment) => (
              <li key={comment.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
                <p className="text-sm text-slate-600">
                  {comment.author.fullName} · {formatDateTime(comment.createdAt)}
                </p>
                <p className="mt-1">{comment.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canReview ? (
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-lg font-medium">Действия бухгалтера</h3>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              runAction(async () => {
                await reportsApi.requestClarification(reportId, clarificationBody);
                setClarificationBody('');
                setMessage('Запрошено уточнение');
              });
            }}
            className="space-y-3"
          >
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600">Замечание</span>
              <textarea
                required
                rows={3}
                value={clarificationBody}
                onChange={(e) => setClarificationBody(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded border border-slate-300 px-4 py-2 hover:bg-slate-50 disabled:opacity-60"
            >
              Запросить уточнение
            </button>
          </form>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                await reportsApi.approve(reportId);
                setMessage('Отчёт утверждён');
              })
            }
            className="rounded bg-emerald-700 px-4 py-2 text-white hover:bg-emerald-600 disabled:opacity-60"
          >
            Утвердить
          </button>
        </section>
      ) : null}
    </div>
  );
}
