import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { applyEach, form, FormField, FormRoot, maxLength, pattern, required, validate, type FieldTree } from '@angular/forms/signals';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { ServiceVariable, ServiceVariables } from '../installed-services/installed-services.models';
import { formatVariablesText, parseVariablesText } from '../installed-services/service-variables-text';
import { InstalledServicesService } from '../installed-services/installed-services.service';
import { IconsComponent } from '../shared/icons.component';
import { ModalComponent } from '../shared/modal.component';
import { SkeletonComponent } from '../shared/skeleton.component';

@Component({
  selector: 'kiban-installed-service-variables-page',
  standalone: true,
  imports: [FormRoot, FormField, RouterLink, IconsComponent, ModalComponent, SkeletonComponent],
  template: `
    <div class="min-w-0 space-y-6">
      <div>
        <a [routerLink]="['/services', serviceId]" class="btn-ghost btn gap-1.5">
          <kiban-icon name="arrow-left" [size]="14" /> {{ saved()?.serviceName ?? 'Service' }}
        </a>
        <h1 class="mt-3 text-xl font-semibold kb-text">Environment variables for {{ saved()?.serviceName }} </h1>
        <p class="mt-1 text-sm c-muted">These variables belong to this service only.</p>
      </div>

      @if (error()) { <p role="alert" class="card-subtle p-4 text-sm kb-text">{{ error() }}</p> }
      @if (notice() && !dirty()) { <p role="status" class="text-sm c-muted">{{ notice() }}</p> }

      @if (loading()) {
        <p role="status" class="sr-only">Loading variables…</p>
        <div class="card space-y-3 p-4" aria-hidden="true">
          <kiban-skeleton width="35%" height="1.25rem" />
          <kiban-skeleton width="55%" height="0.875rem" />
          <kiban-skeleton height="12rem" />
        </div>
      } @else if (saved()) {
        <form class="card space-y-4 p-4" [formRoot]="variableForm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold kb-text">Custom variables</h2>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="btn-secondary btn gap-1.5" [disabled]="!!action()" (click)="openTextEditor()"><kiban-icon name="edit" [size]="14" /> Edit as text</button>
              <button type="button" class="btn-primary btn gap-1.5" [disabled]="!!action() || variables().length >= 100" (click)="addVariable()"><kiban-icon name="plus" [size]="14" /> Add variable</button>
            </div>
          </div>

          @for (variable of variableForm; track variable; let i = $index) {
            <fieldset [disabled]="!!action()" class="min-w-0 space-y-3 rounded-lg border kb-border p-3">
              <legend class="px-1 text-xs c-muted">{{ variable.name().value() || 'New variable' }}</legend>
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <label class="block text-xs c-muted">
                    Name
                    <input class="input mt-1 block w-full font-mono" [formField]="variable.name"
                      [attr.aria-describedby]="variable.name().touched() && variable.name().invalid() ? 'name-errors-' + i : null" />
                  </label>
                  @if (variable.name().touched() && variable.name().invalid()) {
                    <div class="mt-1 text-xs text-red-500" [id]="'name-errors-' + i">
                      @for (error of variable.name().errors(); track error.kind) { <p>{{ error.message }}</p> }
                    </div>
                  }
                </div>
                <label class="block text-xs c-muted">
                  Value type
                  <select class="input mt-1 w-full" [formField]="variable.valueType">
                    <option value="single-line" [disabled]="variable.value().value().includes('\\n') || variable.value().value().includes('\\r')">Single line</option>
                    <option value="multiline">Multiline</option>
                  </select>
                </label>
              </div>
              <div>
                @let isVisible = visibleValues().has(variable.value);
                @let hasValueError = variable.value().touched() && variable.value().invalid();
                <label class="block text-xs c-muted" [for]="'variable-value-' + i">Value</label>
                <div class="mt-1 flex items-start gap-2">
                  @if (variable.valueType().value() === 'multiline') {
                    @if (isVisible) {
                      <textarea class="input block min-w-0 flex-1 font-mono" rows="3" [formField]="variable.value" [id]="'variable-value-' + i"
                        [attr.aria-describedby]="hasValueError ? 'value-errors-' + i : null"></textarea>
                    } @else {
                      <input type="password" class="input block min-w-0 flex-1 font-mono" [id]="'variable-value-' + i"
                        [value]="variable.value().value() ? '********' : ''" placeholder="Show value to edit" readonly
                        [attr.aria-describedby]="hasValueError ? 'value-errors-' + i : null" />
                    }
                  } @else {
                    <input [type]="isVisible ? 'text' : 'password'" autocomplete="off" class="input block min-w-0 flex-1 font-mono"
                      [formField]="variable.value" [id]="'variable-value-' + i" [attr.aria-describedby]="hasValueError ? 'value-errors-' + i : null" />
                  }
                  <button type="button" class="btn-icon shrink-0" [attr.aria-label]="isVisible ? 'Hide value' : 'Show value'"
                    [attr.aria-controls]="'variable-value-' + i" [title]="isVisible ? 'Hide value' : 'Show value'" (click)="toggleValueVisibility(variable.value)">
                    <kiban-icon [name]="isVisible ? 'eye-off' : 'eye'" [size]="15" />
                  </button>
                </div>
                @if (hasValueError) {
                  <div class="mt-1 text-xs text-red-500" [id]="'value-errors-' + i">
                    @for (error of variable.value().errors(); track error.kind) { <p>{{ error.message }}</p> }
                  </div>
                }
              </div>
              <div class="flex flex-wrap items-end gap-3">
                <label class="min-w-0 grow text-xs c-muted">
                  Comment (optional)
                  <input class="input mt-1 w-full" [formField]="variable.comment"
                    [attr.aria-describedby]="variable.comment().invalid() ? 'comment-errors-' + i : null" />
                  @if (variable.comment().invalid()) {
                    <span class="mt-1 block text-red-500" [id]="'comment-errors-' + i">
                      @for (error of variable.comment().errors(); track error.kind) { <span class="block">{{ error.message }}</span> }
                    </span>
                  }
                </label>
                <button type="button" class="btn-ghost btn" [attr.aria-label]="'Remove ' + (variable.name().value() || 'new variable')" (click)="removeVariable(i)">Remove</button>
              </div>
            </fieldset>
          } @empty {
            <p class="text-sm c-muted">No custom variables yet.</p>
          }

          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-xs c-muted">Saving does not redeploy the service.</p>
            <button type="submit" class="btn-primary btn" [disabled]="!!action() || !dirty()">{{ action() === 'save' ? 'Saving…' : 'Save variables' }}</button>
          </div>
        </form>

        @if (saved()?.pending) {
          <section class="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div role="status">
              <h2 class="flex items-center gap-1.5 text-sm font-semibold kb-text">
                <kiban-icon name="warning" [size]="15" class="text-yellow-500" /> Redeploy required
              </h2>
              <p class="mt-1 text-sm c-muted">Variables are saved. Redeploy this service to apply them.</p>
              @if (dirty()) { <p class="mt-1 text-xs c-muted">Save your latest edits before redeploying.</p> }
            </div>
            <button type="button" class="btn-secondary btn gap-1.5" [disabled]="!!action() || dirty()" (click)="submit('apply')">
              <kiban-icon name="restart" [size]="14" /> {{ action() === 'apply' ? 'Redeploying…' : 'Redeploy service' }}
            </button>
          </section>
        }
      } @else {
        <button type="button" class="btn-secondary btn" (click)="load()">Try again</button>
      }
      @if (textEditorOpen()) {
        <kiban-modal title="Edit as text" [wide]="true" (close)="textEditorOpen.set(false)">
          <div class="space-y-3">
            <label class="block text-xs c-muted">
              Environment variables (NAME=VALUE)
              <textarea class="input mt-1 block w-full font-mono" rows="10" spellcheck="false" [formField]="textForm"></textarea>
            </label>
            @if (textSubmitted() && textPreview()?.error; as message) {
              <p role="alert" class="text-sm text-red-500">{{ message }}</p>
            }
            <p class="text-xs c-muted">This replaces the entire list in the form. It does not save or redeploy the service.</p>
            @if (removedCount(); as count) {
              <p role="status" class="text-sm text-yellow-500">{{ count }} existing {{ count === 1 ? 'variable' : 'variables' }} will be removed from the form.</p>
            }
            <div class="flex justify-end gap-2">
              <button type="button" class="btn-secondary btn" (click)="textEditorOpen.set(false)">Cancel</button>
              <button type="button" class="btn-primary btn" (click)="applyTextChanges()">Apply</button>
            </div>
          </div>
        </kiban-modal>
      }
    </div>
  `
})
export class InstalledServiceVariablesPageComponent {
  private readonly services = inject(InstalledServicesService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly serviceId = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  protected readonly saved = signal<ServiceVariables | null>(null);
  protected readonly variables = signal<ServiceVariable[]>([]);
  protected readonly visibleValues = signal<ReadonlySet<FieldTree<string>>>(new Set());
  protected readonly variableForm = form(this.variables, (rows) => {
    applyEach(rows, (row) => {
      required(row.name, { message: 'Enter a variable name.' });
      pattern(row.name, /^[A-Za-z_][A-Za-z0-9_]*$/, { message: 'Start with a letter or underscore. Use only letters, numbers and underscores.' });
      maxLength(row.name, 128, { message: 'Use at most 128 characters.' });
      required(row.value, { message: 'Enter a value.' });
      maxLength(row.value, 16384, { message: 'Use at most 16,384 characters.' });
      maxLength(row.comment, 500, { message: 'Use at most 500 characters.' });
      validate(row.value, ({ value, valueOf }) => {
        if (value().includes('\0')) return { kind: 'null-character', message: 'Remove the null character from the value.' };
        if (valueOf(row.valueType) === 'single-line' && /[\r\n]/.test(value())) {
          return { kind: 'single-line', message: 'Choose Multiline or remove the line breaks.' };
        }
        return null;
      });
    });
  }, { submission: { action: () => this.submit('save') } });
  protected readonly loading = signal(false);
  protected readonly action = signal<'save' | 'apply' | null>(null);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly dirty = computed(() => JSON.stringify(this.variables()) !== JSON.stringify(this.saved()?.variables));

  protected readonly textEditorOpen = signal(false);
  protected readonly textDraft = signal('');
  protected readonly textForm = form(this.textDraft);
  protected readonly textSubmitted = signal(false);
  protected readonly textPreview = computed(() => this.textEditorOpen() ? parseVariablesText(this.textDraft(), this.variables()) : null);
  protected readonly removedCount = computed(() => {
    const preview = this.textPreview()?.variables;
    if (!preview) return 0;
    const names = new Set(preview.map(({ name }) => name));
    return this.variables().filter(({ name }) => name && !names.has(name)).length;
  });

  public constructor() { this.load(); }

  protected load(): void {
    this.loading.set(true);
    this.error.set('');
    this.services.variables(this.serviceId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        this.saved.set(result);
        this.visibleValues.set(new Set());
        this.variableForm().reset(result.variables.map((variable) => ({ ...variable })));
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load variables for this service.');
        this.loading.set(false);
      }
    });
  }

  protected addVariable(): void {
    this.variables.update((rows) => [...rows, { name: '', value: '', comment: '', valueType: 'single-line' }]);
    this.notice.set('');
  }

  protected removeVariable(index: number): void {
    const field = this.variableForm[index]?.value;
    if (field && this.visibleValues().has(field)) this.toggleValueVisibility(field);
    this.variables.update((rows) => rows.filter((_, i) => i !== index));
    this.notice.set('');
  }

  protected toggleValueVisibility(field: FieldTree<string>): void {
    this.visibleValues.update((current) => {
      const updated = new Set(current);
      if (!updated.delete(field)) updated.add(field);
      return updated;
    });
  }

  protected openTextEditor(): void {
    this.textSubmitted.set(false);
    this.textForm().reset(formatVariablesText(this.variables()));
    this.textEditorOpen.set(true);
  }

  protected applyTextChanges(): void {
    this.textSubmitted.set(true);
    const preview = this.textPreview()?.variables;
    if (!preview) return;
    this.visibleValues.set(new Set());
    this.variableForm().reset(preview);
    this.notice.set('');
    this.textEditorOpen.set(false);
  }

  protected async submit(action: 'save' | 'apply'): Promise<void> {
    if (!this.saved() || this.action()) return;
    if (action === 'save' ? !this.dirty() || this.variableForm().invalid() : this.dirty() || !this.saved()?.pending) return;
    this.error.set('');
    this.notice.set('');
    this.action.set(action);
    try {
      const request = action === 'save'
        ? this.services.saveVariables(this.serviceId, this.variables().map(({ name, value, comment, valueType }) => ({ name, value, comment, valueType })))
        : this.services.applyVariables(this.serviceId);
      const result = await firstValueFrom(request.pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: null });
      if (!result) return;
      this.saved.set(result);
      this.visibleValues.set(new Set());
      this.variableForm().reset(result.variables.map((variable) => ({ ...variable })));
      if (!result.pending) this.notice.set(action === 'save' ? 'Variables saved.' : 'Variables applied.');
    } catch (error: unknown) {
      const response = error instanceof HttpErrorResponse ? error.error : null;
      const fallback = action === 'save' ? 'Could not save variables.' : 'Could not redeploy the service.';
      this.error.set(typeof response?.message === 'string' ? response.message : fallback);
    } finally {
      this.action.set(null);
    }
  }
}
