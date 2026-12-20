import { describe, expect, it } from 'vitest';
import type { ServiceVariable } from './installed-services.models';
import { formatVariablesText, parseVariablesText } from './service-variables-text';

const rows: readonly ServiceVariable[] = [
  { name: 'BASE_URL', value: 'https://example.test/?x=1&y=$PATH', comment: 'Public URL', valueType: 'single-line' },
  { name: 'LABEL', value: '  "hello" # literal \\n  ', comment: 'Two\ncomment lines', valueType: 'single-line' },
  { name: 'MESSAGE', value: 'first\nsecond="value"\\', comment: '', valueType: 'multiline' },
  { name: 'ONE_LINE', value: 'one line', comment: '', valueType: 'multiline' }
];

describe('service variable text', () => {
  it('formats the current variables as NAME=VALUE and preserves their contents on round trip', () => {
    const text = formatVariablesText(rows);
    expect(text).toContain('# Public URL\nBASE_URL=https://example.test/?x=1&y=$PATH');
    expect(parseVariablesText(text, rows)).toEqual({ variables: rows });
  });

  it('formats multiline values on one line without changing the saved value or type', () => {
    const variables: readonly ServiceVariable[] = [
      { name: 'MESSAGE', value: 'first\nsecond\r\nthird\n', comment: '', valueType: 'multiline' }
    ];
    const text = formatVariablesText(variables);
    expect(text).toBe(String.raw`MESSAGE="first\nsecond\r\nthird\n"`);
    expect(parseVariablesText(text)).toEqual({ variables });
  });

  it('parses pasted .env text, preserving literal escapes and recognizing actual multiline values', () => {
    const text = '# Public URL\r\nexport BASE_URL=https://example.test/?x=1 # Staging\r\nLITERAL=\'a\\nb\'\r\nMESSAGE=\'first\r\nsecond\'';
    expect(parseVariablesText(text)).toEqual({ variables: [
      { name: 'BASE_URL', value: 'https://example.test/?x=1', comment: 'Public URL\nStaging', valueType: 'single-line' },
      { name: 'LITERAL', value: 'a\\nb', comment: '', valueType: 'single-line' },
      { name: 'MESSAGE', value: 'first\nsecond', comment: '', valueType: 'multiline' }
    ] });
  });

  it('imports escaped newlines in double quotes as Multiline and preserves explicit literals', () => {
    const text = [
      String.raw`MESSAGE="first\nsecond\n"`,
      String.raw`ESCAPED="first\\nsecond"`,
      String.raw`PLAIN=first\nsecond`
    ].join('\n');
    expect(parseVariablesText(text)).toEqual({ variables: [
      { name: 'MESSAGE', value: 'first\nsecond\n', comment: '', valueType: 'multiline' },
      { name: 'ESCAPED', value: 'first\\nsecond', comment: '', valueType: 'single-line' },
      { name: 'PLAIN', value: 'first\\nsecond', comment: '', valueType: 'single-line' }
    ] });
  });

  it.each([
    ['A=one\n# another\nA=two', 'Line 3: Duplicate variable A.'],
    ['# missing\nNO_VALUE=', 'Line 2: Enter a value.'],
    ['# bad\nA="first\nsecond', 'Line 2: Close the quoted value.'],
    ['BAD NAME=no', 'Line 1: Enter a valid variable name.']
  ])('reports an invalid entry with its original line', (text, error) => {
    expect(parseVariablesText(text)).toEqual({ error });
  });
});
