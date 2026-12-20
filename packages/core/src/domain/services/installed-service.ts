export type InstalledServiceStatus = 'pending' | 'installing' | 'running' | 'stopped' | 'failed' | 'removing';

/** A literal, non-sensitive environment value owned by one installed service. */
export interface ServiceVariable {
  readonly name: string;
  readonly value: string;
  readonly comment: string;
  readonly valueType: 'single-line' | 'multiline';
}

export interface InstalledService {
  readonly id: string;
  readonly environmentId: string;
  readonly serviceId: string;
  readonly name: string;
  readonly status: InstalledServiceStatus;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly customVariables?: readonly ServiceVariable[];
  readonly pendingVariables?: readonly ServiceVariable[];
  readonly runtime: Readonly<Record<string, unknown>> | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface InstallServiceInput {
  readonly serviceId: string;
  readonly configuration: Readonly<Record<string, unknown>>;
}
