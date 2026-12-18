import { Folder, GripVertical, Layers, Plus } from 'lucide-react';
import type { VaultState } from '../lib/models';
import { Button } from './ui/button';
import { Empty } from './empty';
export function ProjectLibrary({
  state,
  onOpen,
  onCreate,
  onOrganize,
}: {
  state: VaultState;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onOrganize: () => void;
}) {
  return (
    <section className="project-library">
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>Project Library</h1>
          <p className="muted">Open a project to manage its services and environments.</p>
        </div>
        <div className="heading-actions">
          <Button
            variant="outline"
            size="sm"
            disabled={state.projects.length < 2}
            title={state.projects.length < 2 ? 'Add a second project to organize' : undefined}
            onClick={onOrganize}
          >
            <GripVertical size={16} />
            Organize projects
          </Button>
          <Button onClick={onCreate}>
            <Plus size={16} />
            Create project
          </Button>
        </div>
      </div>
      {!state.projects.length ? (
        <Empty
          icon="project"
          title="Every project starts with a safe place."
          description="Create your first project, then add its services and environments."
        />
      ) : (
        <div className="project-library-list">
          {state.projects.map((project) => {
            const services = state.services.filter((service) => service.project_id === project.id);
            const environments = state.environments.filter((environment) =>
              services.some((service) => service.id === environment.service_id),
            );
            return (
              <button
                className="project-library-item"
                key={project.id}
                onClick={() => onOpen(project.id)}
                aria-label={'Open ' + project.name}
              >
                <Folder size={22} />
                <span>
                  <strong>{project.name}</strong>
                  <span className="muted">
                    <Layers size={14} />
                    {services.length} service{services.length === 1 ? '' : 's'} ·{' '}
                    {environments.length} environment{environments.length === 1 ? '' : 's'}
                  </span>
                </span>
                <span className="project-open">Open →</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
