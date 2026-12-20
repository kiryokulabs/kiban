import '@angular/compiler';
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { submit } from '@angular/forms/signals';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { readFileSync } from 'node:fs';
import { of, throwError } from 'rxjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ServiceVariables } from '../installed-services/installed-services.models';
import { InstalledServicesService } from '../installed-services/installed-services.service';
import { InstalledServiceVariablesPageComponent } from './installed-service-variables-page.component';

vi.mock('../shared/icons.component', () => ({ IconsComponent: class {} }));
vi.mock('../shared/modal.component', () => ({ ModalComponent: class {} }));

class TestVariablesPage extends InstalledServiceVariablesPageComponent {
  public get rows() { return this.variables(); }
  public get failed() { return this.error(); }
  public openText(): void { this.openTextEditor(); }
  public get text() { return this.textEditorOpen() ? this.textDraft() : null; }
  public pasteText(value: string) { this.textDraft.set(value); }
  public get textError() { return this.textPreview()?.error; }
  public get removalCount() { return this.removedCount(); }
  public applyText(): void { this.applyTextChanges(); }
  public add(): void { this.addVariable(); }
  public fill(name: string = row.name, value: string = row.value): void {
    this.variableForm[0]?.name().value.set(name);
    this.variableForm[0]?.value().value.set(value);
  }
  public valueVisible(index: number): boolean {
    const field = this.variableForm[index]?.value;
    return field ? this.visibleValues().has(field) : false;
  }
  public toggleVisibility(index: number): void {
    const field = this.variableForm[index]?.value;
    if (field) this.toggleValueVisibility(field);
  }
  public get nameErrors() { return this.variableForm[0]?.name().errors().map((error) => error.kind); }
  public get valueTouched() { return this.variableForm[0]?.value().touched(); }
  public get valueErrors() { return this.variableForm[0]?.value().errors().map((error) => error.kind); }
  public setMultiline(): void { this.variableForm[0]?.valueType().value.set('multiline'); }
  public remove(): void { this.removeVariable(0); }
  public get pending() { return this.saved()?.pending; }
  public save(): Promise<boolean> { return submit(this.variableForm); }
  public async apply(): Promise<void> { await this.submit('apply'); }
}

const row = { name: 'BASE_URL', value: 'https://example.test/$PATH', comment: '', valueType: 'single-line' as const };
const saved = { serviceName: 'Example', variables: [row], pending: true };

function createPage(initial: ServiceVariables = { serviceName: 'Example', variables: [], pending: false }) {
  const api = {
    variables: vi.fn(() => of(initial)),
    saveVariables: vi.fn(() => of(saved)),
    applyVariables: vi.fn(() => of({ ...saved, pending: false }))
  };
  TestBed.configureTestingModule({ providers: [
    { provide: DOCUMENT, useValue: { querySelectorAll: () => [] } },
    { provide: InstalledServicesService, useValue: api },
    { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'my-service' }) } } }
  ] });
  return { api, page: TestBed.runInInjectionContext(() => new TestVariablesPage()) };
}

describe('Installed service variables page', () => {
  beforeAll(() => TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting()));
  afterEach(() => TestBed.resetTestingModule());
  afterAll(() => TestBed.resetTestEnvironment());
  it('shows the Variables chip with an icon directly after the services link', () => {
    const details = readFileSync(new URL('./installed-service-details-page.component.ts', import.meta.url), 'utf8');
    expect(details).toMatch(/routerLink="\/installed"[^>]*>[^\n]*[Ss]ervices<\/a>\s*@if \(details\(\)\) \{\s*<a [^\n]*'variables'[^\n]*>\s*<kiban-icon [^>]+\/>\s*Variables\s*<\/a>/);
  });

  it('uses the shared skeleton while the variables are loading', () => {
    const source = readFileSync(new URL('./installed-service-variables-page.component.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/@if \(loading\(\)\) \{[^}]*<kiban-skeleton\b/);
  });

  it('opens the current form draft and replaces it on Apply without saving or redeploying', () => {
    const { api, page } = createPage({ ...saved, variables: [row] });
    page.fill(row.name, 'edited in the form');
    page.openText();
    expect(page.text).toBe('BASE_URL=edited in the form');
    page.pasteText('# A note\nTITLE=Example');
    expect(page.removalCount).toBe(1);
    page.applyText();
    expect(page.text).toBeNull();
    expect(page.rows).toMatchObject([{ name: 'TITLE', value: 'Example', comment: 'A note', valueType: 'single-line' }]);
    expect(api.saveVariables).not.toHaveBeenCalled();
    expect(api.applyVariables).not.toHaveBeenCalled();
  });

  it('allows clearing the complete list without saving or redeploying', () => {
    const { api, page } = createPage(saved);
    page.openText();
    page.pasteText('');
    expect(page.removalCount).toBe(1);
    page.applyText();
    expect(page.rows).toEqual([]);
    expect(page.text).toBeNull();
    expect(api.saveVariables).not.toHaveBeenCalled();
    expect(api.applyVariables).not.toHaveBeenCalled();
  });

  it('keeps the editor open for invalid text and leaves the form unchanged', () => {
    const { page } = createPage(saved);
    page.openText();
    page.pasteText('not a variable');
    page.applyText();
    expect(page.text).toBe('not a variable');
    expect(page.textError).toContain('Line 1:');
    expect(page.rows).toMatchObject([row]);
  });

  it('blocks saving required or invalid names with Angular validators', async () => {
    const { api, page } = createPage();
    page.add();
    expect(page.nameErrors).toContain('required');
    await page.save();
    page.fill('BAD NAME');
    expect(page.nameErrors).toContain('pattern');
    await page.save();
    expect(api.saveVariables).not.toHaveBeenCalled();
  });

  it('hides all values initially and toggles each row without changing its value', () => {
    const multiline = { name: 'MESSAGE', value: 'one\ntwo', comment: '', valueType: 'multiline' as const };
    const { api, page } = createPage({ ...saved, variables: [row, multiline] });
    expect([page.valueVisible(0), page.valueVisible(1)]).toEqual([false, false]);
    page.toggleVisibility(0);
    expect([page.valueVisible(0), page.valueVisible(1)]).toEqual([true, false]);
    page.toggleVisibility(1);
    page.toggleVisibility(0);
    expect([page.valueVisible(0), page.valueVisible(1)]).toEqual([false, true]);
    page.remove();
    expect(page.valueVisible(0)).toBe(true);
    expect(page.rows).toMatchObject([multiline]);
    expect(api.saveVariables).not.toHaveBeenCalled();
  });

  it('starts imported rows hidden even if previous values were visible', () => {
    const { page } = createPage(saved);
    page.toggleVisibility(0);
    page.openText();
    page.applyText();
    expect(page.valueVisible(0)).toBe(false);
  });

  it('uses the same spacing below Name and Value for validation messages', () => {
    const source = readFileSync(new URL('./installed-service-variables-page.component.ts', import.meta.url), 'utf8');
    for (const field of ['name', 'value']) {
      expect(source).toContain(`class="mt-1 text-xs text-red-500" [id]="'${field}-errors-' + i"`);
    }
  });

  it('shows a required value error after attempting to save an empty field', async () => {
    const { api, page } = createPage();
    page.add();
    page.fill(row.name, '');
    expect(page.valueTouched).toBe(false);
    await page.save();
    expect(page.valueTouched).toBe(true);
    expect(page.valueErrors).toContain('required');
    expect(api.saveVariables).not.toHaveBeenCalled();
  });

  it('accepts literal values and requires the multiline option for actual line breaks', async () => {
    const { api, page } = createPage();
    page.add();
    page.fill(row.name, 'first\\nsecond');
    expect(page.valueErrors).toEqual([]);
    page.fill(row.name, 'first\nsecond');
    expect(page.valueErrors).toContain('single-line');
    await page.save();
    expect(api.saveVariables).not.toHaveBeenCalled();
    page.setMultiline();
    await page.save();
    expect(api.saveVariables).toHaveBeenCalledWith('my-service', [{ ...row, value: 'first\nsecond', valueType: 'multiline' }]);
  });

  it('saves without redeployment and applies only after the user requests it', async () => {
    const { api, page } = createPage();
    page.add();
    page.fill();
    await page.apply();
    expect(api.applyVariables).not.toHaveBeenCalled();
    await page.save();
    expect(api.saveVariables).toHaveBeenCalledWith('my-service', [row]);
    expect(api.applyVariables).not.toHaveBeenCalled();
    expect(page.pending).toBe(true);
    await page.apply();
    expect(api.applyVariables).toHaveBeenCalledWith('my-service');
    expect(page.pending).toBe(false);
  });

  it('shows pending changes on reload, and preserves them after a failed redeploy', async () => {
    const { api, page } = createPage(saved);
    expect(page.pending).toBe(true);
    api.applyVariables.mockReturnValueOnce(throwError(() => new Error('offline')));
    await page.apply();
    expect(page.failed).toBeTruthy();
    expect(page.pending).toBe(true);
    expect(page.rows).toMatchObject([row]);
  });

  it('prevents redeploy while there are unsaved edits', async () => {
    const { api, page } = createPage(saved);
    page.remove();
    await page.apply();
    expect(page.rows).toEqual([]);
    expect(api.applyVariables).not.toHaveBeenCalled();
  });
});
