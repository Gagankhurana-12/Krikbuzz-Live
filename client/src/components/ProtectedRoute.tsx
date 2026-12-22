import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks';
import { Container } from './Container';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <section className="flex flex-1 items-center justify-center py-24">
        <Container className="text-center text-sm text-slate-400">
          Checking authentication...
        </Container>
      </section>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
