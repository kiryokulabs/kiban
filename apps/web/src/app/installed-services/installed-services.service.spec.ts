import type { HttpClient } from '@angular/common/http';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { InstalledServicesService } from './installed-services.service';
interface HttpCall { readonly method: string; readonly url: string; readonly body?: unknown; readonly options?: unknown; }
const createHttpClient = () => { const calls: HttpCall[] = []; const http = { get: vi.fn((url: string, options?: unknown) => { calls.push({ method: 'GET', url, options }); return of([]); }), post: vi.fn((url: string, body: unknown, options?: unknown) => { calls.push({ method: 'POST', url, body, options }); return of({ id: 'service-1' }); }), patch: vi.fn((url: string, body: unknown, options?: unknown) => { calls.push({ method: 'PATCH', url, body, options }); return of({ id: 'service-1' }); }), delete: vi.fn((url: string, options?: unknown) => { calls.push({ method: 'DELETE', url, options }); return of(null); }) }; return { http: http as unknown as HttpClient, calls }; };
describe('InstalledServicesService', () => {
  it('loads and applies variables for the selected installed service', () => {
    const { http, calls } = createHttpClient();
    const service = new InstalledServicesService(http);
    const variables = [{ name: 'BASE_URL', value: 'https://example.test/$PATH', comment: '', valueType: 'single-line' as const }];
    service.variables('service-1').subscribe();
    service.saveVariables('service-1', variables).subscribe();
    service.applyVariables('service-1').subscribe();
    expect(calls).toEqual([
      { method: 'GET', url: '/api/services/service-1/variables', options: { withCredentials: true } },
      { method: 'PATCH', url: '/api/services/service-1/variables', body: { variables }, options: { withCredentials: true } },
      { method: 'POST', url: '/api/services/service-1/variables/apply', body: {}, options: { withCredentials: true } }
    ]);
  });
  it('lists all installed services with credentials', () => { const { http, calls } = createHttpClient(); new InstalledServicesService(http).listAll().subscribe(); expect(calls).toEqual([{ method: 'GET', url: '/api/services', options: { withCredentials: true } }]); });
  it('installs services in an environment with credentials', () => { const { http, calls } = createHttpClient(); const service = new InstalledServicesService(http); const body = { serviceId: 'postgresql', configuration: {} }; service.install('project-1', 'env-1', body).subscribe(); expect(calls).toEqual([{ method: 'POST', url: '/api/projects/project-1/environments/env-1/services', body, options: { withCredentials: true } }]); });
  it('starts services through generic service endpoint', () => { const { http, calls } = createHttpClient(); new InstalledServicesService(http).start('service-1').subscribe(); expect(calls).toEqual([{ method: 'PATCH', url: '/api/services/service-1/start', body: {}, options: { withCredentials: true } }]); });
});
