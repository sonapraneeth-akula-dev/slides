import { existsSync } from 'node:fs';
import { APP_ENVS, DEV_API_PORT, UI_PORTS, isAppEnv } from '../src/app-env';

const appEnv = process.argv[2];
if (!isAppEnv(appEnv)) {
  console.error(`Usage: bun scripts/env.ts <${APP_ENVS.join('|')}>`);
  process.exit(2);
}

const aot = './build/host.aot';

function run(cmd: string[], env: Record<string, string>): never {
  const child = Bun.spawn(cmd, { stdout: 'inherit', stderr: 'inherit', stdin: 'inherit', env: { ...process.env, ...env } });
  const stop = () => { try { child.kill(); } catch { /* already exited */ } };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  child.exited.then(code => process.exit(code));
  return undefined as never;
}

if (appEnv === 'dev') {
  run([process.execPath, './scripts/dev.ts'], {
    APP_ENV: 'dev',
    SLIDES_DEV_PORT: process.env.SLIDES_DEV_PORT ?? String(UI_PORTS.dev),
    SLIDES_DEV_API_PORT: process.env.SLIDES_DEV_API_PORT ?? String(DEV_API_PORT),
  });
} else {
  if (!existsSync(aot) || !existsSync('./dist/index.html')) {
    const build = Bun.spawnSync([process.execPath, 'run', 'build:prod'], { stdout: 'inherit', stderr: 'inherit' });
    if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
  }
  run([process.execPath, '--aot-program-file', aot], { APP_ENV: appEnv, PORT: String(UI_PORTS[appEnv]) });
}
