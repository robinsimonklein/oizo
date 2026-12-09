import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    schemaSql: string;
  }
}

// The SQL comes from `schema.ts` and not from migrations, which are only generated at commit time.
export default (project: TestProject) => {
  project.provide('schemaSql', execFileSync('pnpm', ['exec', 'drizzle-kit', 'export'], { encoding: 'utf8' }));
};
