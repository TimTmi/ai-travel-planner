export function resolveApiPort(env: NodeJS.ProcessEnv): number {
  const raw = env['PORT'] || env['API_PORT'];
  if (!raw) {
    throw new Error('Missing environment variable PORT or API_PORT. See .env.example.');
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port "${raw}": expected an integer from 1 to 65535.`);
  }
  return port;
}
