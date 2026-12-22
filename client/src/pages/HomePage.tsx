import { Container } from '../components';

export function HomePage() {
  return (
    <section className="flex flex-1 items-center justify-center py-24">
      <Container className="text-center">
        <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
          Krikbuzz Live
        </h1>
        <p className="mt-4 text-lg text-slate-300">
          Your live cricket experience starts here.
        </p>
      </Container>
    </section>
  );
}
