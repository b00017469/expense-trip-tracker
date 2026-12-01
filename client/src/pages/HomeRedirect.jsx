import { Navigate } from 'react-router-dom';
import { ROLES } from '@shared/roles.js';
import { useAuth } from '../auth.jsx';

export default function HomeRedirect() {
  const { user, loading } = useAuth();

  if (loading) {
    return <p className="text-slate-600">Загрузка…</p>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={user.role === ROLES.ACCOUNTANT ? '/inbox' : '/trips'} replace />;
}
