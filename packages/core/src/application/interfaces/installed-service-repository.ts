import type { ServiceDefinition } from '../../domain/catalog/service-definition.js';
import type { Environment } from '../../domain/projects/project.js';
import type { InstalledService, InstalledServiceStatus, ServiceVariable } from '../../domain/services/installed-service.js';

export interface InstallationPlan {
  readonly serviceDefinition: ServiceDefinition;
  readonly environment: Environment;
  readonly variables: Readonly<Record<string, unknown>>;
  readonly customVariables?: readonly ServiceVariable[];
  readonly publicEndpoints?: readonly RuntimePublicEndpoint[];
}

export interface RuntimePublicEndpoint {
  readonly name: string;
  readonly service: string;
  readonly port: number;
  readonly host: string;
  readonly url: string;
  readonly protocol: 'http' | 'https';
}

export function parseRuntimePublicEndpoints(
  runtime: Readonly<Record<string, unknown>> | null | undefined
): readonly RuntimePublicEndpoint[] {
  const publicEndpoints = runtime?.['publicEndpoints'];
  if (!Array.isArray(publicEndpoints)) return [];
  return publicEndpoints.flatMap((endpoint): readonly RuntimePublicEndpoint[] => {
    if (!endpoint || typeof endpoint !== 'object' || Array.isArray(endpoint)) return [];
    const record = endpoint as Readonly<Record<string, unknown>>;
    const name = record['name'];
    const service = record['service'];
    const port = record['port'];
    const host = record['host'];
    const url = record['url'];
    if (typeof name !== 'string' || typeof service !== 'string' || typeof port !== 'number' || typeof host !== 'string' || typeof url !== 'string') return [];
    const protocol = record['protocol'] === 'http' || record['protocol'] === 'https' ? record['protocol'] : url.startsWith('https://') ? 'https' : 'http';
    return [{ name, service, port, host, url, protocol }];
  });
}

export interface RuntimeResult {
  readonly status: InstalledServiceStatus;
  readonly runtime?: Readonly<Record<string, unknown>> | null;
  readonly message?: string;
}

export interface RuntimeHealth {
  readonly status: 'healthy' | 'unhealthy' | 'unknown';
  readonly message?: string;
}

export interface RuntimeProvider {
  install(plan: InstallationPlan): Promise<RuntimeResult>;
  redeploy(service: InstalledService, plan: InstallationPlan): Promise<RuntimeResult>;
  uninstall(service: InstalledService): Promise<RuntimeResult>;
  start(service: InstalledService): Promise<RuntimeResult>;
  stop(service: InstalledService): Promise<RuntimeResult>;
  restart(service: InstalledService): Promise<RuntimeResult>;
  health(service: InstalledService): Promise<RuntimeHealth>;
  refresh?(service: InstalledService): Promise<RuntimeResult>;
  updatePublicEndpoints?(service: InstalledService, publicEndpoints: readonly RuntimePublicEndpoint[]): Promise<RuntimeResult>;
  getLogs?(service: InstalledService): Promise<string>;
}

export interface InstalledServiceRepository {
  create(input: Omit<InstalledService, 'id' | 'createdAt' | 'updatedAt'>): Promise<InstalledService>;
  findById(id: string): Promise<InstalledService | null>;
  listAll(): Promise<readonly InstalledService[]>;
  listByEnvironmentId(environmentId: string): Promise<readonly InstalledService[]>;
  findByEnvironmentIdAndName(environmentId: string, name: string): Promise<InstalledService | null>;
  updateStatus(id: string, status: InstalledServiceStatus, runtime?: Readonly<Record<string, unknown>> | null): Promise<InstalledService | null>;
  updateConfiguration(id: string, configuration: Readonly<Record<string, unknown>>, status: InstalledServiceStatus, runtime?: Readonly<Record<string, unknown>> | null): Promise<InstalledService | null>;
  saveVariables(id: string, variables: readonly ServiceVariable[]): Promise<InstalledService | null>;
  updateVariables(id: string, variables: readonly ServiceVariable[], status: InstalledServiceStatus, runtime: Readonly<Record<string, unknown>> | null): Promise<InstalledService | null>;
  delete(id: string): Promise<boolean>;
}
