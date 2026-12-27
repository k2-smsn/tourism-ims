import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

const insideModule = {
  group: ['@/modules/*/*'],
  message: 'Use a module only through its index.ts.',
};
const pages = { group: ['@/app/*', 'next', 'next/*', 'react', 'react-dom'], message: 'Rules do not depend on pages.' };
const modules = { group: ['@/modules/*'], message: 'This layer knows no business rules.' };

const refuse = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

const rules = [
  { ignores: ['.*/', 'node_modules/', 'next-env.d.ts', 'test-results/', 'playwright-report/'] },
  ...next,
  ...typescript,
  { files: ['src/app/**', 'tools/**'], rules: refuse(insideModule) },
  { files: ['src/modules/**'], rules: refuse(insideModule, pages) },
  { files: ['src/platform/**'], rules: refuse(modules, pages) },
  { files: ['src/ui/**'], rules: refuse(modules, { group: ['@/app/*', '@/platform/*'], message: 'The design system only draws.' }) },
];

export default rules;
