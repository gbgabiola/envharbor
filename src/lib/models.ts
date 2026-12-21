import { z } from 'zod';

z.config({ jitless: true });

export const variableSchema = z
  .object({
    id: z.uuid(),
    key: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Use a valid environment variable name.')
      .max(256),
    value: z.string().max(1_048_576),
    note: z.string().max(10_000),
  })
  .strict();
export type Variable = z.infer<typeof variableSchema>;
export const variablesSchema = z
  .array(variableSchema)
  .max(10_000)
  .superRefine((rows, ctx) => {
    const keys = new Set<string>();
    const ids = new Set<string>();
    for (const row of rows) {
      if (keys.has(row.key) || ids.has(row.id))
        ctx.addIssue({ code: 'custom', message: 'Duplicate variables are not allowed.' });
      keys.add(row.key);
      ids.add(row.id);
    }
  });
const base64 = z
  .string()
  .max(16_000_000)
  .regex(/^[A-Za-z0-9+/]*={0,2}$/);
export const cipherSchema = z
  .object({
    version: z.literal(1),
    iv: base64,
    data: base64,
  })
  .strict();
export type Cipher = z.infer<typeof cipherSchema>;
export const profileSchema = z
  .object({
    id: z.uuid(),
    formatVersion: z.literal(1),
    kdf: z
      .object({
        name: z.literal('PBKDF2'),
        hash: z.literal('SHA-256'),
        iterations: z.number().int().min(600_000).max(1_000_000),
        salt: base64,
      })
      .strict(),
    passphrase: cipherSchema,
    recovery: cipherSchema,
  })
  .strict();
export type Profile = z.infer<typeof profileSchema>;
const name = z.string().trim().min(1).max(100);
export const projectSchema = z.object({ id: z.uuid(), vault_id: z.uuid(), name }).strict();
export const serviceSchema = z.object({ id: z.uuid(), project_id: z.uuid(), name }).strict();
export const environmentSchema = z
  .object({
    id: z.uuid(),
    service_id: z.uuid(),
    name,
    payload: cipherSchema,
    revision: z.number().int().nonnegative(),
    updated_at: z.string(),
  })
  .strict();
export type Project = z.infer<typeof projectSchema>;
export type Service = z.infer<typeof serviceSchema>;
export type Environment = z.infer<typeof environmentSchema>;
/** Production environments get extra visual warnings before their values change. */
export const isProduction = (environment: Pick<Environment, 'name'>) =>
  environment.name.toLowerCase() === 'production';
export interface VaultState {
  profile: Profile | null;
  vaultRevision: number;
  projects: Project[];
  services: Service[];
  environments: Environment[];
}
export const emptyState = (): VaultState => ({
  profile: null,
  vaultRevision: 0,
  projects: [],
  services: [],
  environments: [],
});

export const bundleSchema = z
  .object({
    formatVersion: z.literal(1),
    createdAt: z.iso.datetime(),
    projects: z.array(projectSchema).max(1_000),
    services: z.array(serviceSchema).max(5_000),
    environments: z
      .array(
        environmentSchema
          .omit({ payload: true, revision: true, updated_at: true })
          .extend({ variables: variablesSchema }),
      )
      .max(10_000),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    const projectIds = new Set(bundle.projects.map((p) => p.id));
    const serviceIds = new Set(bundle.services.map((s) => s.id));
    const environmentIds = new Set(bundle.environments.map((e) => e.id));
    if (
      projectIds.size !== bundle.projects.length ||
      serviceIds.size !== bundle.services.length ||
      environmentIds.size !== bundle.environments.length ||
      bundle.services.some((s) => !projectIds.has(s.project_id)) ||
      bundle.environments.some((e) => !serviceIds.has(e.service_id))
    ) {
      ctx.addIssue({ code: 'custom', message: 'Invalid backup relationships.' });
    }
  });
export type Bundle = z.infer<typeof bundleSchema>;
export const backupSchema = z
  .object({
    format: z.literal('envharbor'),
    formatVersion: z.literal(1),
    profile: profileSchema,
    payload: cipherSchema,
  })
  .strict();
export type Backup = z.infer<typeof backupSchema>;

export const vaultStateSchema = z
  .object({
    profile: profileSchema.nullable(),
    vaultRevision: z.number().int().nonnegative(),
    projects: z.array(projectSchema),
    services: z.array(serviceSchema),
    environments: z.array(environmentSchema),
  })
  .strict();
