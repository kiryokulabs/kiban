import type { ServiceDefinition } from '../../domain/catalog/service-definition.js';
import type { Environment } from '../../domain/projects/project.js';
import { ProjectNotFoundError, ProjectValidationError } from '../../domain/projects/project-errors.js';
import type { InstallServiceInput, InstalledService, InstalledServiceStatus, ServiceVariable } from '../../domain/services/installed-service.js';
import type { CatalogRepository } from '../interfaces/catalog-repository.js';
import { parseRuntimePublicEndpoints, type InstallationPlan, type InstalledServiceRepository, type RuntimeProvider, type RuntimePublicEndpoint } from '../interfaces/installed-service-repository.js';
import type { EnvironmentRepository } from '../interfaces/project-repository.js';

const STATUS_TRANSITIONS: Readonly<Record<InstalledServiceStatus, readonly InstalledServiceStatus[]>> = {
  pending: ['installing', 'removing'],
  installing: ['running', 'failed'],
  running: ['stopped', 'removing'],
  stopped: ['running', 'removing'],
  failed: ['removing'],
  removing: []
};

/** Coordinates generic service installation without depending on a concrete runtime. */
export class InstalledServiceManager {
  public constructor(
    private readonly installedServices: InstalledServiceRepository,
    private readonly environments: EnvironmentRepository,
    private readonly catalog: CatalogRepository,
    private readonly runtime: RuntimeProvider
  ) {}

  /** Installs a catalog service into an environment through a generic runtime plan. */
  public async install(projectId: string, environmentId: string, input: InstallServiceInput): Promise<InstalledService> {
    const environment = await this.validateEnvironment(projectId, environmentId);
    const serviceDefinition = await this.validateServiceDefinition(input.serviceId);
    this.validateConfiguration(serviceDefinition, input.configuration);
    const duplicate = await this.installedServices.findByEnvironmentIdAndName(environment.id, serviceDefinition.metadata.name);
    if (duplicate) {
      throw new ProjectValidationError('A service with this name is already installed in this environment.');
    }
    const plan = this.createInstallationPlan(environment, serviceDefinition, input.configuration);
    const result = await this.runtime.install(plan);
    const status = result.status === 'running' ? 'running' : 'failed';
    return this.installedServices.create({
      environmentId: environment.id,
      serviceId: serviceDefinition.id,
      name: serviceDefinition.metadata.name,
      status,
      configuration: input.configuration,
      runtime: result.runtime ?? null
    });
  }

  /** Lists every installed service. */
  public listAll(): Promise<readonly InstalledService[]> {
    return this.installedServices.listAll();
  }

  /** Lists installed services in an environment. */
  public async listByEnvironment(projectId: string, environmentId: string): Promise<readonly InstalledService[]> {
    const environment = await this.validateEnvironment(projectId, environmentId);
    return this.installedServices.listByEnvironmentId(environment.id);
  }

  /** Gets one installed service. */
  public async get(id: string): Promise<InstalledService> {
    const service = await this.installedServices.findById(id);
    if (!service) {
      throw new ProjectNotFoundError();
    }
    return service;
  }

  /** Uninstalls runtime resources then deletes the installed service record. */
  public async delete(id: string): Promise<void> {
    const service = await this.get(id);
    await this.runtime.uninstall(service);
    const deleted = await this.installedServices.delete(id);
    if (!deleted) {
      throw new ProjectNotFoundError();
    }
  }


  /** Updates configuration and redeploys runtime resources without deleting persistent data. */
  public async updateConfiguration(id: string, configuration: Readonly<Record<string, unknown>>): Promise<InstalledService> {
    const service = await this.get(id);
    const result = await this.redeploy(service, configuration, service.customVariables);
    const status = result.status === 'running' ? 'running' : 'failed';
    const updated = await this.installedServices.updateConfiguration(id, configuration, status, result.runtime ?? null);
    if (!updated) {
      throw new ProjectNotFoundError();
    }
    return updated;
  }

  /** Saves validated custom variables without deploying the service. */
  public async saveVariables(id: string, input: unknown): Promise<InstalledService> {
    const service = await this.get(id);
    const definition = await this.validateServiceDefinition(service.serviceId);
    const variables = this.validateVariables(input, service, definition);
    const updated = await this.installedServices.saveVariables(id, variables);
    if (!updated) throw new ProjectNotFoundError();
    return updated;
  }

  /** Redeploys one installed service using only its saved pending variables. */
  public async applyVariables(id: string): Promise<InstalledService> {
    const service = await this.get(id);
    if (!service.pendingVariables) throw new ProjectValidationError('There are no saved variable changes to apply.');
    const definition = await this.validateServiceDefinition(service.serviceId);
    const variables = this.validateVariables(service.pendingVariables, service, definition);
    const result = await this.redeploy(service, service.configuration, variables, definition);
    if (result.status !== 'running') return this.updateStatus(id, 'failed', result.runtime);
    const updated = await this.installedServices.updateVariables(id, variables, 'running', result.runtime ?? null);
    if (!updated) throw new ProjectNotFoundError();
    return updated;
  }

  private async redeploy(
    service: InstalledService,
    configuration: Readonly<Record<string, unknown>>,
    customVariables?: readonly ServiceVariable[],
    definition?: ServiceDefinition
  ) {
    const environment = await this.environments.findById(service.environmentId);
    if (!environment) throw new ProjectNotFoundError();
    const serviceDefinition = definition ?? await this.validateServiceDefinition(service.serviceId);
    this.validateConfiguration(serviceDefinition, configuration);
    const publicEndpoints = parseRuntimePublicEndpoints(service.runtime);
    const plan = this.createInstallationPlan(environment, serviceDefinition, configuration, publicEndpoints);
    return this.runtime.redeploy(service, customVariables ? { ...plan, customVariables } : plan);
  }

  private validateVariables(input: unknown, service: InstalledService, definition: ServiceDefinition): readonly ServiceVariable[] {
    if (!Array.isArray(input) || input.length > 100) {
      throw new ProjectValidationError('Expected a list of up to 100 variables.');
    }
    const managed = new Set([
      ...Object.keys(service.configuration),
      ...Object.keys(definition.schema['properties'] ?? {}),
      ...definition.runtime.services.flatMap((component) => component.environment.map((entry) => entry.key))
    ]);
    const names = new Set<string>();
    return input.map((item: unknown) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ProjectValidationError('Invalid variable.');
      const record = item as Readonly<Record<string, unknown>>;
      const { name, value, comment, valueType } = record;
      if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || name === '__proto__') {
        throw new ProjectValidationError('Variable names must start with a letter or underscore and contain only letters, numbers or underscores.');
      }
      if (managed.has(name) || /^(KIBAN_|SERVICE_URL_|SERVICE_FQDN_)/.test(name)) {
        throw new ProjectValidationError(`${name} is already managed by the service or Kiban.`);
      }
      if (names.has(name)) throw new ProjectValidationError(`Duplicate variable: ${name}.`);
      if (Object.keys(record).length !== 4 || (valueType !== 'single-line' && valueType !== 'multiline') ||
          typeof comment !== 'string' || comment.length > 500 || typeof value !== 'string' || value.length > 16384 ||
          value.includes('\0') || (valueType === 'single-line' && /[\r\n]/.test(value))) {
        throw new ProjectValidationError(`Invalid value, comment or value type for ${name}.`);
      }
      names.add(name);
      return { name, value, comment, valueType };
    });
  }

  /** Redeploys runtime resources using the current configuration without deleting persistent data. */
  public async recreate(id: string): Promise<InstalledService> {
    const service = await this.get(id);
    return this.updateConfiguration(service.id, service.configuration);
  }

  /** Starts a stopped service through the runtime provider. */
  public async start(id: string): Promise<InstalledService> {
    const service = await this.get(id);
    this.assertTransition(service.status, 'running');
    const result = await this.runtime.start(service);
    return this.updateStatus(id, result.status, result.runtime);
  }

  /** Stops a running service through the runtime provider. */
  public async stop(id: string): Promise<InstalledService> {
    const service = await this.get(id);
    this.assertTransition(service.status, 'stopped');
    const result = await this.runtime.stop(service);
    return this.updateStatus(id, result.status, result.runtime);
  }

  /** Restarts a service through the runtime provider. */
  public async restart(id: string): Promise<InstalledService> {
    const service = await this.get(id);
    const result = await this.runtime.restart(service);
    return this.updateStatus(id, result.status, result.runtime);
  }

  /** Persists refreshed runtime metadata without changing service configuration. */
  public async updateRuntime(id: string, runtime: Readonly<Record<string, unknown>> | null): Promise<InstalledService> {
    const service = await this.get(id);
    return this.updateStatus(id, service.status, runtime);
  }

  private async validateEnvironment(projectId: string, environmentId: string): Promise<Environment> {
    const environment = await this.environments.findById(environmentId);
    if (!environment || environment.projectId !== projectId) {
      throw new ProjectNotFoundError();
    }
    return environment;
  }

  private async validateServiceDefinition(serviceId: string): Promise<ServiceDefinition> {
    const service = (await this.catalog.listItems()).find((item) => item.id === serviceId);
    if (!service) {
      throw new ProjectValidationError('Unknown service definition.');
    }
    return service;
  }

  private validateConfiguration(service: ServiceDefinition, configuration: Readonly<Record<string, unknown>>): void {
    if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
      throw new ProjectValidationError('Missing configuration.');
    }
    const required = Array.isArray(service.schema['required']) ? service.schema['required'] : [];
    for (const key of required) {
      if (typeof key === 'string' && (configuration[key] === undefined || configuration[key] === null || configuration[key] === '')) {
        throw new ProjectValidationError(`Missing configuration value: ${key}.`);
      }
    }
    const additionalProperties = service.schema['additionalProperties'];
    const properties = service.schema['properties'];
    if (additionalProperties === false && properties && typeof properties === 'object' && !Array.isArray(properties)) {
      const allowed = new Set(Object.keys(properties));
      for (const key of Object.keys(configuration)) {
        if (!allowed.has(key)) {
          throw new ProjectValidationError(`Unknown configuration value: ${key}.`);
        }
      }
    }
  }

  private createInstallationPlan(
    environment: Environment,
    serviceDefinition: ServiceDefinition,
    configuration: Readonly<Record<string, unknown>>,
    publicEndpoints?: readonly RuntimePublicEndpoint[]
  ): InstallationPlan {
    return { serviceDefinition, environment, variables: configuration, ...(publicEndpoints && publicEndpoints.length > 0 ? { publicEndpoints } : {}) };
  }

  private assertTransition(from: InstalledServiceStatus, to: InstalledServiceStatus): void {
    if (!STATUS_TRANSITIONS[from].includes(to)) {
      throw new ProjectValidationError(`Invalid service status transition from ${from} to ${to}.`);
    }
  }

  private async updateStatus(
    id: string,
    status: InstalledServiceStatus,
    runtime: Readonly<Record<string, unknown>> | null | undefined
  ): Promise<InstalledService> {
    const service = await this.installedServices.updateStatus(id, status, runtime);
    if (!service) {
      throw new ProjectNotFoundError();
    }
    return service;
  }
}
