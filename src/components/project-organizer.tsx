import type { Project } from '../lib/models';
import { repository } from '../lib/repository';
import { MetadataOrganizer, type OrganizerSession } from './metadata-organizer';
export function ProjectOrganizer({
  projects,
  vaultId,
  ...session
}: OrganizerSession & { projects: Project[]; vaultId: string }) {
  return (
    <MetadataOrganizer
      {...session}
      items={projects}
      kind="project"
      description="Change the order in the sidebar and Project Library."
      onSave={(expected, ids) => repository.organizeProjects(vaultId, expected, ids)}
    />
  );
}
