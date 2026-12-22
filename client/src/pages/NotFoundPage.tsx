import { Link } from 'react-router-dom';
import { Container } from '../components';

export function NotFoundPage() {
  return (
    <section className="flex flex-1 items-center justify-center py-24">
      <Container className="text-center">
        <p className="text-sm font-medium uppercase tracking-widest text-emerald-400">404</p>
        <h1 className="mt-2 text-3xl font-bold text-white">Page not found</h1>
        <p className="mt-3 text-slate-400">The page you requested does not exist.</p>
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
