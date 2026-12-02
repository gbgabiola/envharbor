import type { PGlite } from '@electric-sql/pglite';
export function createTestDatabase(options?: { through?: string }): Promise<PGlite>;
