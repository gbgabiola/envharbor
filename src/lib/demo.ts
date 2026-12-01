import { createVault, encryptVariables } from './crypto';
import { repository } from './repository';
import { demoMode } from './supabase';
let seeding: Promise<void> | undefined;
export function seedDemo() {
  if (!demoMode) return Promise.resolve();
  seeding ??= (async () => {
    const { profile, key } = await createVault('envharbor demo passphrase');
    await repository.create(profile);
    const project = crypto.randomUUID(),
      service = crypto.randomUUID();
    await repository.addProject(project, profile.id, 'Caffeinawa');
    await repository.addService(service, project, 'Storefront');
    await repository.addEnvironments(
      await Promise.all(
        ['Development', 'Staging', 'Production'].map(async (name) => {
          const id = crypto.randomUUID();
          return {
            id,
            service_id: service,
            name,
            payload: await encryptVariables(key, profile.id, id, [
              {
                id: crypto.randomUUID(),
                key: 'APP_URL',
                value: 'https://example.invalid',
                note: 'Synthetic example URL',
              },
              {
                id: crypto.randomUUID(),
                key: 'API_KEY',
                value: 'demo-only-not-a-real-secret',
                note: 'Replace in your own vault',
              },
              {
                id: crypto.randomUUID(),
                key: 'DATABASE_URL',
                value: 'postgresql://demo:demo@localhost:5432/example',
                note: '',
              },
            ]),
          };
        }),
      ),
    );
    await repository.addProject(crypto.randomUUID(), profile.id, 'Portfolio');
  })();
  return seeding;
}
