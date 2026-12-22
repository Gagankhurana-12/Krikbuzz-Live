import { useNavigate } from 'react-router-dom';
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

  return (
    <section className="flex flex-1 items-center justify-center py-16">
      <Container className="max-w-md">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold text-white">Profile</h1>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium uppercase tracking-wide text-emerald-300">
              {user.role}
            </span>
          </div>

          <dl className="mt-6 space-y-4 text-sm">
            <div>
              <dt className="text-slate-400">Name</dt>
              <dd className="mt-0.5 font-medium text-white">{user.name}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Email</dt>
              <dd className="mt-0.5 font-medium text-white">{user.email}</dd>
            </div>
            <div>
              <dt className="text-slate-400">User ID</dt>
              <dd className="mt-0.5 font-mono text-xs text-slate-300">{user.id}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleLogout}
            className="mt-8 w-full rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
          >
            Sign out
          </button>
        </div>
      </Container>
    </section>
  );
}
