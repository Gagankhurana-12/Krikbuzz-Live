import { Link } from 'react-router-dom';
import { useAuth } from '../hooks';
import type { UserRole } from '../types';
import { Container } from './Container';

interface RoleGuardProps {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}

export function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <section className="flex flex-1 items-center justify-center py-24">
        <Container className="text-center text-sm text-slate-400">
          Checking permissions...
        </Container>
      </section>
    );
  }

  if (!isAuthenticated || !user || !allowedRoles.includes(user.role)) {
    return (
      <section className="flex flex-1 items-center justify-center py-24">
        <Container className="text-center">
          <p className="text-sm font-medium uppercase tracking-widest text-rose-400">403</p>
          <h1 className="mt-2 text-2xl font-bold text-white">Access denied</h1>
          <p className="mt-3 text-slate-400">
            You do not have permission to view this page.
          </p>
          <Link
            to="/"
            className="mt-6 inline-block rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            Back to home
          </Link>
        </Container>
      </section>
    );
  }

  return <>{children}</>;
}
