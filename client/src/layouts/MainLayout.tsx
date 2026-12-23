import { Link, Outlet, useNavigate } from 'react-router-dom';
import { Container } from '../components';
import { useAuth } from '../hooks';

export function MainLayout() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <Container className="flex h-16 max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link to="/" className="text-lg font-bold tracking-tight text-emerald-400">
              Krikbuzz Live
            </Link>
            <Link
              to="/"
              className="hidden text-sm font-medium text-slate-300 transition hover:text-white sm:inline-block"
            >
              Match Centre
            </Link>
          </div>

          <nav aria-label="Main navigation" className="flex items-center gap-3 text-sm sm:gap-4">
            {isAuthenticated && user ? (
              <>
                <Link to="/profile" className="text-slate-300 transition hover:text-white">
                  {user.name}
                </Link>
                <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium uppercase text-emerald-300 sm:inline-block">
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="text-slate-300 transition hover:text-white">
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </Container>
      </header>

      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-slate-800/80 py-5 text-center text-xs text-slate-500">
        <Container className="max-w-6xl">
          Krikbuzz Live &mdash; Real-Time Cricket Match Centre
        </Container>
      </footer>
    </div>
  );
}
