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
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <Container className="flex h-16 items-center justify-between">
          <Link to="/" className="text-lg font-semibold tracking-tight text-emerald-400">
            Krikbuzz Live
          </Link>

          <nav className="flex items-center gap-4 text-sm">
            {isAuthenticated && user ? (
              <>
                <Link to="/profile" className="text-slate-300 transition hover:text-white">
                  {user.name}
                </Link>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium uppercase text-emerald-300">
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
        <Container>Krikbuzz Live &mdash; Phase 1 Authentication &amp; Authorization</Container>
      </footer>
    </div>
  );
}
