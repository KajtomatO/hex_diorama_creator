// Build identity (same rules as the sibling project) and download names (PLAN.md D38).
import { describe, expect, it } from 'vitest';
import { BUILD, buildInfo, buildTitle, shownDate, versionString } from '../../../src/app/buildInfo';
import { downloadName, fileStem } from '../../../src/app/download';
import { APP_NAME } from '../../../src/app/version';

describe('build info', () => {
  it('a release shows only its number; other builds add channel and commit', () => {
    expect(versionString('2.0.0', 'stable', 'a1b2c3d')).toBe('2.0.0');
    expect(versionString('2.1.0', 'beta', 'a1b2c3d')).toBe('2.1.0-beta+a1b2c3d');
    expect(versionString('2.0.0', 'local', 'a1b2c3d-dirty')).toBe('2.0.0-local+a1b2c3d-dirty');
  });

  it('the tooltip names the app, the version, the kind of build, the date and the commit', () => {
    expect(APP_NAME).toBe('Hex Diorama Creator');
    expect(shownDate('2026-11-09T10:15:42Z')).toBe('9 Nov 2026, 10:15 UTC');
    const t = buildTitle(buildInfo('2.0.0', 'beta', 'abc1234', '2026-11-09T10:15:42Z'));
    expect(t).toBe('Hex Diorama Creator 2.0.0-beta+abc1234\nBeta: the newest changes, not released yet, so they may have mistakes. Built from the code of 9 Nov 2026, 10:15 UTC (commit abc1234).');
    expect(buildTitle(buildInfo('2.0.0', 'local', 'x', null))).toContain('built on an unknown date (commit x)');
  });

  it('vitest defines the build constants from package.json', () => {
    expect(BUILD.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(BUILD.channel).toBe('local');
  });
});

describe('download names', () => {
  it('adds the extension once and replaces characters file systems refuse', () => {
    expect(downloadName('Castle Hill', '.stl')).toBe('Castle Hill.stl');
    expect(downloadName('castle.hexdio', '.hexdio')).toBe('castle.hexdio');
    expect(downloadName('castle.HEXDIO', '.hexdio')).toBe('castle.hexdio');
    expect(downloadName('a/b:c*?', '.3mf')).toBe('a_b_c__.3mf');
    expect(downloadName('   ', '.stl')).toBe('Untitled.stl');
    expect(downloadName('..hidden', '.stl')).toBe('hidden.stl');
  });

  it('file stem', () => {
    expect(fileStem('castle.hexdio')).toBe('castle');
    expect(fileStem('a.b.hexdio')).toBe('a.b');
    expect(fileStem('noext')).toBe('noext');
  });
});
