import { Link, useNavigate } from 'react-router-dom';
import { Container } from '../components';
import { useAuth } from '../hooks';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  if (!user) {
    return null;
  }

  const initial = user.name.trim().charAt(0).toUpperCase() || 'F';

  return (
    <section className="flex flex-1 items-center justify-center py-12 sm:py-16">
      <Container className="max-w-lg">
        <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/80 shadow-xl">
          <div className="h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-500" />

          <div className="p-7 sm:p-8">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/25 to-sky-500/20 text-2xl font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                {initial}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-xl font-bold text-white">{user.name}</h1>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    {user.role}
                  </span>
                </div>
                <p className="truncate text-sm text-slate-400">{user.email}</p>
              </div>
            </div>

            <dl className="mt-6 divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-slate-950/60 text-sm">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-slate-400">Account type</dt>
                <dd className="font-medium capitalize text-white">{user.role}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-slate-400">Email</dt>
                <dd className="truncate font-medium text-white">{user.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-slate-400">User ID</dt>
                <dd className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-300 ring-1 ring-slate-800">
                  {user.id}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <Link
                to="/"
                className="flex-1 rounded-lg bg-emerald-500 px-4 py-2.5 text-center text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Go to Match Centre
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg border border-slate-700 bg-slate-800/80 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
