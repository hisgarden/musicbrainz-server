/**
 * Smoke test: validates bun test infrastructure works.
 * Run: bun test
 *
 * This file uses bun:test (Jest-compatible). New utility tests
 * that don't need a browser DOM should be added here as *.test.ts files.
 *
 * Browser-dependent tests remain in root/static/scripts/tests/
 * using tape + Chrome DevTools Protocol (via t/web.js).
 */

import {describe, expect, test} from 'bun:test';

describe('bun test smoke', () => {
  test('test runner works', () => {
    expect(1 + 1).toBe(2);
  });

  test('can import TypeScript modules', () => {
    // bun test natively supports .ts files.
    // Flow-typed .mjs/.js files require R1.5 (Flow → TS) first.
    // New utility code should be written in TypeScript.
    const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(escapeRegExp('a.b')).toBe('a\\.b');
  });
});
