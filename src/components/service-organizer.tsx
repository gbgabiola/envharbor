import type { Service } from '../lib/models';
import { repository } from '../lib/repository';
import { MetadataOrganizer, type OrganizerSession } from './metadata-organizer';
export function ServiceOrganizer({
  services,
  projectId,
  projectName,
  ...session
}: OrganizerSession & { services: Service[]; projectId: string; projectName: string }) {
  return (
    <MetadataOrganizer
      {...session}
      items={services}
      kind="service"
      description={'Change the service order in ' + projectName + '.'}
      onSave={(expected, ids) => repository.organizeServices(projectId, expected, ids)}
    />
  );
}
