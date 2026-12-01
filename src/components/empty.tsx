import type { ReactNode } from 'react';
import { Folder, Layers, KeyRound } from 'lucide-react';
export function Empty({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon: string;
}) {
  return (
    <section className="empty-state">
      <div className="empty-icon">
        {icon === 'project' ? (
          <Folder size={28} />
        ) : icon === 'service' ? (
          <Layers size={28} />
        ) : (
          <KeyRound size={28} />
        )}
      </div>
      <h2>{title}</h2>
      <p className="muted">{description}</p>
      {action}
    </section>
  );
}
