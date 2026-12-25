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
    <div className="flex min-h-screen flex-col text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
        <Container className="flex h-16 max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-white transition hover:opacity-90"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-sm shadow-emerald-500/20"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M5.6 5.6c3.2 2.4 3.2 10.4 0 12.8" />
                  <path d="M18.4 5.6c-3.2 2.4-3.2 10.4 0 12.8" />
                </svg>
              </span>
              <span>
                Krikbuzz <span className="text-emerald-400">Live</span>
              </span>
            </Link>

            <Link
              to="/"
              className="hidden rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800/60 hover:text-white sm:inline-flex"
            >
              Match Centre
            </Link>
          </div>

          <nav aria-label="Main navigation" className="flex items-center gap-2.5 text-sm sm:gap-3.5">
            {isAuthenticated && user ? (
              <>
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-slate-200 transition hover:bg-slate-800/70 hover:text-white"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold uppercase text-emerald-300">
                    {user.name.slice(0, 1)}
                  </span>
                  <span className="hidden sm:inline">{user.name}</span>
                </Link>
                <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300 sm:inline-block">
                  {user.role}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg px-3 py-1.5 font-medium text-slate-300 transition hover:bg-slate-800/70 hover:text-white"
                >
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 font-semibold text-slate-950 shadow-sm shadow-emerald-500/20 transition hover:bg-emerald-400"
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

      <footer className="mt-8 border-t border-slate-800/80 bg-slate-950/60 py-6 text-xs text-slate-500">
        <Container className="flex max-w-7xl flex-col items-center justify-between gap-2 sm:flex-row">
          <span className="font-medium text-slate-400">
            Krikbuzz <span className="text-emerald-400">Live</span> &mdash; Real-Time Cricket Match Centre
          </span>
          <span>Powered by Native WebSockets &middot; MongoDB &middot; Redis Pub/Sub &middot; Groq AI</span>
        </Container>
      </footer>
    </div>
  );
}
