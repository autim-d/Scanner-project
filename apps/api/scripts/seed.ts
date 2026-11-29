import { execFileSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSeedSql } from '../src/seed-sql.js';

async function main(): Promise<void> {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const apiRoot = path.resolve(scriptDir, '..');
  const tmpSqlPath = path.join(apiRoot, '.seed-tmp.sql');

  const sql = await buildSeedSql();
  writeFileSync(tmpSqlPath, sql, 'utf8');

  try {
    const wranglerBin = path.join(apiRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
    execFileSync(
      process.execPath,
      [wranglerBin, 'd1', 'execute', 'invite-db', '--local', '--file', '.seed-tmp.sql'],
      {
        cwd: apiRoot,
        stdio: 'inherit',
      }
    );
    console.log('Seeded demo event: Regular x15, VIP x5, Press x3 (23 invitations).');
  } finally {
    unlinkSync(tmpSqlPath);
  }
}

main().catch((error) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
});
