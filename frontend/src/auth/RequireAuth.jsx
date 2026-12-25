import { Navigate, useLocation } from 'react-router-dom';
import { getStoredToken } from '../lib/api';

export default function RequireAuth({ children }) {
  const token = getStoredToken();
  const location = useLocation();

  if (!token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
}
