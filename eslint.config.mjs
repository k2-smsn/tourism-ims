import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

const insideModule = { group: ['**/modules/*/*'], message: 'Use a module only through its index.ts.' };
const besideSystem = {
  group: ['**/modules/*/*', '!**/modules/*/system'],
  message: 'Use a module only through its index.ts, or its system.ts for work that nobody asks for.',
};
const pages = { group: ['@/app/*', 'next', 'next/*', 'react', 'react-dom'], message: 'Rules do not depend on pages.' };
const outside = { group: ['../*'], message: 'Leave this folder only with an address that starts with @, so the borders are checked.' };
const internal = {
  group: ['@/modules/audit', '@/modules/events', '@/modules/files'],
  message: 'A page asks the module that owns the record.',
};
// Everything else of the platform, such as the database or the storage, is refused to pages. Without a database, they
// cannot call the functions that modules keep for each other.
const pageTools = ['clock', 'environment', 'examples', 'money', 'refusal', 'words'];
const platform = {
  group: ['@/platform/*', ...pageTools.map((name) => `!@/platform/${name}`)],
  message: 'A page asks a module, and the module uses the platform.',
};
const links = { group: ['next/link'], message: 'Use the link of @/ui/link, which does not fetch every page ahead.' };
const modules = { group: ['**/modules/*'], message: 'This layer knows no business rules.' };

const refuse = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

const rules = [
  { ignores: ['.*/', 'node_modules/', 'infra/', 'next-env.d.ts', 'test-results/', 'playwright-report/'] },
  ...next,
  ...typescript,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
  { files: ['src/app/**'], rules: refuse(insideModule, internal, platform, links) },
  { files: ['tools/**'], rules: refuse(besideSystem) },
  { files: ['src/modules/**'], rules: refuse(insideModule, pages, outside) },
  { files: ['src/jobs/**'], rules: refuse(besideSystem, pages, outside) },
  { files: ['src/platform/**'], rules: refuse(modules, pages, outside) },
  { files: ['src/ui/**'], rules: refuse(modules, { group: ['@/app/*', '@/platform/*'], message: 'The design system only draws.' }, links) },
  { files: ['src/ui/link.tsx'], rules: refuse(modules) },
];

export default rules;
