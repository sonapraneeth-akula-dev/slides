export type AppEnv = 'dev' | 'test' | 'ppe' | 'prod';

export const APP_ENVS: readonly AppEnv[] = ['dev', 'test', 'ppe', 'prod'];

// slides.prayoga.in: A=6 -> UI 18<A><E>, dev API 20<A><E>
export const UI_PORTS: Record<AppEnv, number> = { dev: 18062, test: 18064, ppe: 18067, prod: 18068 };
export const DEV_API_PORT = 20062;

export function isAppEnv(value: string | undefined): value is AppEnv {
  return APP_ENVS.includes(value as AppEnv);
}

/** Port a host listens on when APP_ENV selects an environment. */
export function envHostPort(value: string | undefined = process.env.APP_ENV): number | undefined {
  return isAppEnv(value) ? (value === 'dev' ? DEV_API_PORT : UI_PORTS[value]) : undefined;
}

/** Per-environment library root, used only when APP_ENV is set and no explicit library is passed. */
export function envLibraryRoot(value: string | undefined = process.env.APP_ENV, cwd = process.cwd()): string | undefined {
  return isAppEnv(value) ? `${cwd}/data/${value}` : undefined;
}

/** Accept reverse-proxied *.prayoga.in and *.prayoga.localhost Host/Origin when a deployment environment is active. */
export function isProxyHost(host: string | null, origin: string | null): boolean {
  if (!isAppEnv(process.env.APP_ENV) || host === null || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.prayoga\.(?:in|localhost)$/.test(host)) return false;
  return origin === null || origin === `https://${host}` || origin === `http://${host}`;
}
