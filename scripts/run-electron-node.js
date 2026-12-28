const { spawnSync } = require('node:child_process');
const electronPath = require('electron');

const args = process.argv.slice(2);
const result = spawnSync(electronPath, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1'
  }
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 0);
