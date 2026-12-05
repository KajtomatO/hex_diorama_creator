// UndoStack (DESIGN.md §6.1): push/undo/redo, merging (never into the saved step), macros (D35: undo ignored while
// open; an empty macro records nothing), the clean state (D13) and no-op commands (D15). The Python app used Qt's
// QUndoStack; its observable rules are ported here against a tiny counter command.
import { describe, expect, it } from 'vitest';
import { type Command, UndoStack } from '../../../src/core/editing';

/** A command on a shared counter: adds `delta`; merges with the next MergeAdd. */
class Add implements Command {
  constructor(
    readonly box: { v: number },
    public delta: number,
    readonly label = `add ${delta}`,
  ) {}
  isNoop(): boolean {
    return this.delta === 0;
  }
  redo(): void {
    this.box.v += this.delta;
  }
  undo(): void {
    this.box.v -= this.delta;
  }
}

class MergeAdd extends Add {
  mergeWith(next: Command): boolean {
    if (!(next instanceof MergeAdd)) return false;
    this.delta += next.delta;
    return true;
  }
}

function setup() {
  const box = { v: 0 };
  const h = new UndoStack();
  let notes = 0;
  h.subscribe(() => notes++);
  return { box, h, notes: () => notes };
}

describe('push / undo / redo', () => {
  it('push runs the command and records it', () => {
    const { box, h } = setup();
    expect(h.push(new Add(box, 2))).toBe(true);
    expect(box.v).toBe(2);
    expect(h.count).toBe(1);
    expect(h.canUndo).toBe(true);
    expect(h.canRedo).toBe(false);
    expect(h.undoLabel).toBe('add 2');
    expect(h.redoLabel).toBeNull();
  });

  it('undo and redo move through the steps', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.push(new Add(box, 10));
    h.undo();
    expect(box.v).toBe(1);
    expect(h.redoLabel).toBe('add 10');
    h.undo();
    expect(box.v).toBe(0);
    expect(h.canUndo).toBe(false);
    h.undo(); // nothing left: ignored
    expect(box.v).toBe(0);
    h.redo();
    h.redo();
    expect(box.v).toBe(11);
    h.redo(); // nothing left: ignored
    expect(box.v).toBe(11);
  });

  it('a push after undo discards the redo list', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.push(new Add(box, 10));
    h.undo();
    h.push(new Add(box, 100));
    expect(h.count).toBe(2);
    expect(h.canRedo).toBe(false);
    expect(box.v).toBe(101);
  });

  it('a command that throws in redo is not recorded and keeps the redo list', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.undo();
    const bad: Command = {
      label: 'bad',
      isNoop: () => false,
      redo: () => {
        throw new Error('boom');
      },
      undo: () => {},
    };
    expect(() => h.push(bad)).toThrow('boom');
    expect(h.count).toBe(1);
    expect(h.canRedo).toBe(true);
  });

  it('listeners hear every change and can unsubscribe', () => {
    const { box, h, notes } = setup();
    h.push(new Add(box, 1));
    h.undo();
    h.redo();
    h.setClean();
    expect(notes()).toBe(4);
    const off = h.subscribe(() => {
      throw new Error('should be gone');
    });
    off();
    h.undo();
    expect(notes()).toBe(5);
  });
});

describe('no-op commands (PLAN.md D15)', () => {
  it('a command that changes nothing is neither run nor recorded', () => {
    const { box, h, notes } = setup();
    let ran = false;
    const noop: Command = { label: 'noop', isNoop: () => true, redo: () => (ran = true), undo: () => {} };
    expect(h.push(noop)).toBe(false);
    expect(ran).toBe(false);
    expect(h.count).toBe(0);
    expect(h.isClean()).toBe(true);
    expect(notes()).toBe(0);
    expect(box.v).toBe(0);
  });

  it('a no-op push keeps the redo list', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.undo();
    h.push(new Add(box, 0));
    expect(h.canRedo).toBe(true);
  });

  it('a merge that returns to the starting value removes the step', () => {
    const { box, h } = setup();
    h.push(new Add(box, 5));
    h.setClean();
    h.push(new MergeAdd(box, 1));
    h.push(new MergeAdd(box, 2));
    expect(h.count).toBe(2);
    expect(h.isClean()).toBe(false);
    h.push(new MergeAdd(box, -3));
    expect(box.v).toBe(5);
    expect(h.count).toBe(1);
    expect(h.isClean()).toBe(true);
  });
});

describe('merging', () => {
  it('consecutive mergeable commands are one step', () => {
    const { box, h } = setup();
    h.push(new MergeAdd(box, 1));
    h.push(new MergeAdd(box, 2));
    h.push(new MergeAdd(box, 3));
    expect(h.count).toBe(1);
    expect(box.v).toBe(6);
    h.undo();
    expect(box.v).toBe(0);
  });

  it('a different command in between starts a new step', () => {
    const { box, h } = setup();
    h.push(new MergeAdd(box, 1));
    h.push(new Add(box, 10));
    h.push(new MergeAdd(box, 2));
    expect(h.count).toBe(3);
  });

  it('never merges into the step at the saved position', () => {
    const { box, h } = setup();
    h.push(new MergeAdd(box, 1));
    h.setClean();
    h.push(new MergeAdd(box, 2));
    expect(h.count).toBe(2);
    expect(h.isClean()).toBe(false);
    h.undo();
    expect(box.v).toBe(1);
    expect(h.isClean()).toBe(true); // undoing the first change after a save is clean again
  });

  it('does not merge into a step reached by undo', () => {
    const { box, h } = setup();
    h.push(new MergeAdd(box, 1));
    h.push(new Add(box, 10));
    h.undo();
    h.push(new MergeAdd(box, 2));
    expect(h.count).toBe(2);
    h.undo();
    expect(box.v).toBe(1);
  });

  it('a step after a macro never merges into the macro', () => {
    const { box, h } = setup();
    h.beginMacro('m');
    h.push(new MergeAdd(box, 1));
    h.endMacro();
    h.push(new MergeAdd(box, 2));
    expect(h.count).toBe(2);
  });
});

describe('macros', () => {
  it('commands run at once and become one step', () => {
    const { box, h } = setup();
    h.beginMacro('stroke');
    h.push(new Add(box, 1));
    expect(box.v).toBe(1); // immediate feedback
    h.push(new Add(box, 2));
    h.push(new Add(box, 4));
    expect(h.endMacro()).toBe(true);
    expect(h.count).toBe(1);
    expect(h.undoLabel).toBe('stroke');
    h.undo();
    expect(box.v).toBe(0);
    h.redo();
    expect(box.v).toBe(7);
  });

  it('an empty macro records nothing and keeps the redo list', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.undo();
    h.beginMacro('empty');
    h.push(new Add(box, 0)); // no-op
    expect(h.endMacro()).toBe(false);
    expect(h.count).toBe(1);
    expect(h.canRedo).toBe(true);
    expect(h.isClean()).toBe(true);
  });

  it('undo and redo are ignored while a macro is open (D35)', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.push(new Add(box, 2));
    h.undo();
    h.beginMacro('stroke');
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    h.undo();
    h.redo();
    expect(box.v).toBe(1);
    h.push(new Add(box, 10));
    h.undo();
    expect(box.v).toBe(11);
    h.endMacro();
    expect(h.canUndo).toBe(true);
    h.undo();
    expect(box.v).toBe(1);
  });

  it('nested macros join the outer one', () => {
    const { box, h } = setup();
    h.beginMacro('outer');
    h.push(new Add(box, 1));
    h.beginMacro('inner');
    h.push(new Add(box, 2));
    expect(h.endMacro()).toBe(false);
    expect(h.macroOpen).toBe(true);
    expect(h.endMacro()).toBe(true);
    expect(h.count).toBe(1);
    expect(h.undoLabel).toBe('outer');
  });

  it('endMacro without beginMacro throws', () => {
    expect(() => new UndoStack().endMacro()).toThrow();
  });

  it('a macro with edits makes the project modified while it is open', () => {
    const { box, h } = setup();
    h.beginMacro('stroke');
    expect(h.isClean()).toBe(true);
    h.push(new Add(box, 1));
    expect(h.isClean()).toBe(false);
    h.endMacro();
    expect(h.isClean()).toBe(false);
  });
});

describe('clean state (PLAN.md D13)', () => {
  it('a new stack is clean; an edit makes it modified; undo to the save point is clean again', () => {
    const { box, h } = setup();
    expect(h.isClean()).toBe(true);
    h.push(new Add(box, 1));
    expect(h.isClean()).toBe(false);
    h.undo();
    expect(h.isClean()).toBe(true);
    h.redo();
    expect(h.isClean()).toBe(false);
  });

  it('setClean marks the current position as saved', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.push(new Add(box, 2));
    h.setClean();
    expect(h.isClean()).toBe(true);
    h.undo();
    expect(h.isClean()).toBe(false);
    h.redo();
    expect(h.isClean()).toBe(true);
  });

  it('a saved position in a discarded redo list is never clean again', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.push(new Add(box, 2));
    h.setClean();
    h.undo();
    h.undo();
    h.push(new Add(box, 5));
    expect(h.isClean()).toBe(false);
    h.undo();
    expect(h.isClean()).toBe(false);
    h.redo();
    expect(h.isClean()).toBe(false);
  });

  it('clear forgets every step and is clean', () => {
    const { box, h } = setup();
    h.push(new Add(box, 1));
    h.beginMacro('open');
    h.push(new Add(box, 1));
    h.clear();
    expect(h.count).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.macroOpen).toBe(false);
    expect(h.isClean()).toBe(true);
  });
});
