import type { ServiceVariable } from './installed-services.models';

type VariablesTextResult =
  | { readonly variables: ServiceVariable[]; readonly error?: never }
  | { readonly error: string; readonly variables?: never };

/** Formats the form draft as editable .env text without interpolating values. */
export function formatVariablesText(variables: readonly ServiceVariable[]): string {
  return variables.map(({ name, value, comment }) => {
    const lines = comment ? comment.split('\n').map((line) => '# ' + line) : [];
    const quote = value !== value.trim() || /[\r\n#'"]/.test(value);
    const formatted = quote
      ? '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\r', '\\r').replaceAll('\n', '\\n') + '"'
      : value;
    return [...lines, name + '=' + formatted].join('\n');
  }).join('\n');
}

/** Parses a complete .env draft. Dollar signs stay literal; double quotes allow escaped newlines. */
export function parseVariablesText(text: string, previous: readonly ServiceVariable[] = []): VariablesTextResult {
  const lines = text.split(/\r?\n/);
  const variables: ServiceVariable[] = [];
  const names = new Set<string>();
  const previousByName = new Map(previous.map((variable) => [variable.name, variable]));
  let comments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? '').trimStart();
    if (!line) { comments = []; continue; }
    if (line.startsWith('#')) { comments.push(line.slice(1).replace(/^ /, '')); continue; }

    const lineNumber = i + 1;
    const equals = line.indexOf('=');
    if (equals < 0) return { error: 'Line ' + lineNumber + ': Use NAME=VALUE.' };
    const name = line.slice(0, equals).replace(/^export[ \t]+/, '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || name === '__proto__') {
      return { error: 'Line ' + lineNumber + ': Enter a valid variable name.' };
    }
    if (names.has(name)) return { error: 'Line ' + lineNumber + ': Duplicate variable ' + name + '.' };
    if (variables.length >= 100) return { error: 'Line ' + lineNumber + ': Use at most 100 variables.' };

    let value = line.slice(equals + 1).trimStart();
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      const quoted = /^(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)')([^\n]*)/;
      const match = quoted.exec(value) ?? quoted.exec([value, ...lines.slice(i + 1)].join('\n'));
      if (!match) return { error: 'Line ' + lineNumber + ': Close the quoted value.' };
      const tail = (match[3] ?? '').trim();
      if (tail && !tail.startsWith('#')) return { error: 'Line ' + lineNumber + ': Unexpected text after the quoted value.' };
      if (tail) comments.push(tail.slice(1).trim());
      i += match[0].split('\n').length - 1;
      value = (match[1] ?? match[2] ?? '').replace(/\\([\\'"nr])/g, (original: string, escaped: string) => {
        if (quote === '"' && escaped === 'n') return '\n';
        if (quote === '"' && escaped === 'r') return '\r';
        return escaped === quote || escaped === '\\' ? escaped : original;
      });
    } else {
      const inline = /(^|[ \t]+)#/.exec(value);
      if (inline) {
        comments.push(value.slice(inline.index + inline[0].length).trim());
        value = value.slice(0, inline.index);
      }
      value = value.trimEnd();
    }
    if (!value) return { error: 'Line ' + lineNumber + ': Enter a value.' };
    if (value.includes('\0') || value.length > 16384) {
      return { error: 'Line ' + lineNumber + ': Use at most 16,384 characters and no null characters.' };
    }
    const comment = comments.join('\n');
    if (comment.length > 500) return { error: 'Line ' + lineNumber + ': Use at most 500 characters for the comment.' };

    const existing = previousByName.get(name);
    const valueType = /[\r\n]/.test(value) ? 'multiline' : existing?.value === value ? existing.valueType : 'single-line';
    variables.push({ name, value, comment, valueType });
    names.add(name);
    comments = [];
  }
  return { variables };
}
