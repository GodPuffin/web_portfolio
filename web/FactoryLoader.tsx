import type { CSSProperties, Ref } from 'react';

// Three crates ride a small conveyor while the belt beneath fills with real loading progress.
export function FactoryLoader({ ref, leaving = false }: { ref?: Ref<HTMLDivElement>; leaving?: boolean }) {
  return <div className="factory-loader" data-leaving={leaving || undefined} ref={ref} role="status">
    <div className="factory-loader-belt" role="progressbar" aria-label="Loading the factory" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0}>
      <span className="factory-loader-fill" />
      {[0, 1, 2].map(i => <span className="factory-loader-crate" key={i} style={{ '--i': i } as CSSProperties} />)}
    </div>
    <span>Loading the factory…</span>
  </div>;
}
