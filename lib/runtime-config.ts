// Keep legacy environment aliases until existing deployments have migrated.
export function appConfig(key: string): string | undefined {
  return process.env[`APP79A_${key}`] ?? process.env[`KHUTWA_${key}`];
}
