// The mouse scheme (DESIGN.md §7.3, PLAN.md D3) and keyboard shortcuts (PLAN.md D33).
import { describe, expect, it } from 'vitest';
import { classifyPress, wheelFactor } from '../../../src/view/controls';
import { type KeyLike, isTextField, shortcutFor } from '../../../src/app/shortcuts';

const none = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

describe('classifyPress (D3)', () => {
  it('plain left and right buttons belong to the tool', () => {
    expect(classifyPress(0, none)).toEqual({ kind: 'tool', button: 'primary' });
    expect(classifyPress(2, none)).toEqual({ kind: 'tool', button: 'secondary' });
  });

  it('Alt+left is the secondary action, for trackpads and macOS', () => {
    expect(classifyPress(0, { ...none, altKey: true })).toEqual({ kind: 'tool', button: 'secondary' });
  });

  it('the camera needs a modifier or the middle button', () => {
    expect(classifyPress(0, { ...none, shiftKey: true })).toEqual({ kind: 'camera', mode: 'orbit' });
    expect(classifyPress(0, { ...none, ctrlKey: true })).toEqual({ kind: 'camera', mode: 'pan' });
    expect(classifyPress(0, { ...none, metaKey: true })).toEqual({ kind: 'camera', mode: 'pan' });
    expect(classifyPress(0, { ...none, ctrlKey: true, shiftKey: true })).toEqual({ kind: 'camera', mode: 'spin' });
    expect(classifyPress(0, { ...none, metaKey: true, shiftKey: true })).toEqual({ kind: 'camera', mode: 'spin' });
    expect(classifyPress(1, none)).toEqual({ kind: 'camera', mode: 'pan' });
  });

  it('back/forward buttons do nothing', () => {
    expect(classifyPress(3, none)).toBeNull();
    expect(classifyPress(4, none)).toBeNull();
  });

  it('wheel: down zooms out, up zooms in, lines and pages scaled to pixels', () => {
    expect(wheelFactor(100, 0)).toBeGreaterThan(1);
    expect(wheelFactor(-100, 0)).toBeLessThan(1);
    expect(wheelFactor(100, 0) * wheelFactor(-100, 0)).toBeCloseTo(1, 12);
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48, 0), 12);
    // One huge event is capped, so a flung trackpad cannot jump through the model.
    expect(wheelFactor(1e6, 0)).toBe(wheelFactor(500, 0));
  });
});

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

describe('shortcuts (D33)', () => {
  it('file and undo shortcuts with Ctrl or Cmd', () => {
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      expect(shortcutFor(key('o', mod), false)).toBe('open');
      expect(shortcutFor(key('s', mod), false)).toBe('save');
      expect(shortcutFor(key('S', { ...mod, shiftKey: true }), false)).toBe('saveAs');
      expect(shortcutFor(key('z', mod), false)).toBe('undo');
      expect(shortcutFor(key('y', mod), false)).toBe('redo');
      expect(shortcutFor(key('Z', { ...mod, shiftKey: true }), false)).toBe('redo');
    }
  });

  it('New has no shortcut: the browser owns Ctrl+N', () => {
    expect(shortcutFor(key('n', { ctrlKey: true }), false)).toBeNull();
  });

  it('Esc, tools 1/2/3 and W for paint walls', () => {
    expect(shortcutFor(key('Escape'), false)).toBe('clearSelection');
    expect(shortcutFor(key('1'), false)).toBe('toolRaise');
    expect(shortcutFor(key('2'), false)).toBe('toolPaint');
    expect(shortcutFor(key('3'), false)).toBe('toolSelect');
    expect(shortcutFor(key('w'), false)).toBe('togglePaintWalls');
    expect(shortcutFor(key('W'), false)).toBe('togglePaintWalls');
    expect(shortcutFor(key('4'), false)).toBeNull();
    expect(shortcutFor(key('1', { altKey: true }), false)).toBeNull();
  });

  it('inside a text field Ctrl+Z is the field\'s own undo, and typing is typing; open and save still work', () => {
    expect(shortcutFor(key('z', { ctrlKey: true }), true)).toBeNull();
    expect(shortcutFor(key('y', { ctrlKey: true }), true)).toBeNull();
    expect(shortcutFor(key('1'), true)).toBeNull();
    expect(shortcutFor(key('w'), true)).toBeNull();
    expect(shortcutFor(key('Escape'), true)).toBeNull();
    expect(shortcutFor(key('s', { ctrlKey: true }), true)).toBe('save');
    expect(shortcutFor(key('o', { ctrlKey: true }), true)).toBe('open');
  });

  it('letters follow the physical key, so Ctrl+Z works on other layouts', () => {
    expect(shortcutFor(key('я', { ctrlKey: true, code: 'KeyZ' }), false)).toBe('undo');
    expect(shortcutFor(key('&', { code: 'Digit1' }), false)).toBe('toolRaise');
  });

  it('text fields are inputs that take typing, textareas, selects and editable elements', () => {
    expect(isTextField({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget)).toBe(true);
    expect(isTextField({ tagName: 'INPUT', type: 'number' } as unknown as EventTarget)).toBe(true);
    expect(isTextField({ tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget)).toBe(false);
    expect(isTextField({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isTextField({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTextField({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
    expect(isTextField(null)).toBe(false);
  });
});
