import type { KeyboardEvent } from 'react';
import type { Environment } from '../lib/models';
export function EnvironmentTabs({
  environments,
  selectedId,
  panelId,
  onSelect,
}: {
  environments: Environment[];
  selectedId?: string;
  panelId: string;
  onSelect: (id: string) => void;
}) {
  const current = Math.max(
    0,
    environments.findIndex((environment) => environment.id === selectedId),
  );
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const last = environments.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? current === last
          ? 0
          : current + 1
        : event.key === 'ArrowLeft'
          ? current === 0
            ? last
            : current - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (next < 0 || !environments.length) return;
    event.preventDefault();
    onSelect(environments[next].id);
    (event.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  }
  return (
    <div className="environment-tabs" role="tablist" aria-label="Environments" onKeyDown={navigate}>
      {environments.map((environment, index) => (
        <button
          type="button"
          role="tab"
          id={'tab-' + environment.id}
          aria-controls={panelId}
          aria-selected={environment.id === selectedId}
          tabIndex={index === current ? 0 : -1}
          key={environment.id}
          className={environment.id === selectedId ? 'selected' : ''}
          onClick={() => onSelect(environment.id)}
        >
          <span
            className={
              environment.name.toLowerCase() === 'production' ? 'env-dot production' : 'env-dot'
            }
          />
          {environment.name}
        </button>
      ))}
    </div>
  );
}
