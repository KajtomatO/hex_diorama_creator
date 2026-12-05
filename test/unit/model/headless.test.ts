// Port of tests/model/test_headless.py: the domain model imports nothing but its own files (no DOM, no three.js,
// nothing from app/view/ui), so it stays testable and reusable (§3.1). tsconfig.core.json enforces the DOM half.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('../../../src/core/model/', import.meta.url);

describe('model layering', () => {
  it('imports only sibling model files', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      const specs = [...src.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/g), ...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
      for (const s of specs) expect(s, `${f} imports ${s}`).toMatch(/^\.\/[\w.]+$/);
    }
  });
});
