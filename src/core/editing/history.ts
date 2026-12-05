/**
 * One undoable change to the project (DESIGN.md §6.1). A command captures the exact prior values of what it
 * touches when it is built, so undo restores them rather than applying an inverse delta (lowering a level-0 hex
 * clamps, so "+1" would not undo "−1").
 */
export interface Command {
  /** Shown after "Undo" / "Redo": "Raise 3 hexes", "Change hex_width_mm". */
  readonly label: string;
  redo(): void;
  undo(): void;
  /**
   * True when running the command would leave the project as it is (PLAN.md D15): such a command is never
   * executed or recorded. Commands that merge answer for their merged state, so a field spun back to its old
   * value drops out of the stack.
   */
  isNoop(): boolean;
  /**
   * Folds `next`, which has already been executed, into this command and returns true, or returns false to keep
   * them apart. Only ever offered the command pushed straight after this one.
   */
  mergeWith?(next: Command): boolean;
}

/** One recorded undo step: a single command, or the commands of a macro run in order. */
class Entry {
  constructor(
    readonly label: string,
    readonly commands: Command[],
    /** Macro steps never take merges, even when they hold one command. */
    readonly macro: boolean,
  ) {}

  redo(): void {
    for (const c of this.commands) c.redo();
  }

  undo(): void {
    for (let i = this.commands.length - 1; i >= 0; i--) this.commands[i].undo();
  }
}

/**
 * The single undo stack (DESIGN.md §6.1, PLAN.md D13, D15, D35).
 *
 * - `push` runs a command and records it, unless it changes nothing (D15).
 * - Consecutive commands may merge (same parameter, same color's RGB, groove depth), but never into the step at
 *   the saved position, so undoing the first change after a save returns to the clean state.
 * - A macro groups everything pushed while it is open into one step; commands still run at once (strokes need
 *   instant feedback). An empty macro records nothing. Undo and redo are ignored while a macro is open (D35).
 * - "Modified" is the stack position only: clean when the position equals the one of the last save/load/new.
 */
export class UndoStack {
  private entries: Entry[] = [];
  /** Number of applied entries; entries at and above it are the redo list. */
  private index = 0;
  /** The index at the last save, or -1 once that state can no longer be reached by undo/redo. */
  private cleanIndex = 0;
  /** Commands run by the open macro so far; null when no macro is open. */
  private macro: { label: string; commands: Command[]; depth: number } | null = null;
  /** Set by undo/redo: the next push starts its own step even if it could merge with the one below. */
  private sealed = false;
  private readonly listeners = new Set<() => void>();

  /**
   * Runs `cmd` and records it as a step (or as part of the open macro). Returns false, running nothing, when the
   * command reports it changes nothing. A command whose redo throws is not recorded and the error propagates.
   */
  push(cmd: Command): boolean {
    if (cmd.isNoop()) return false;
    if (this.macro !== null) {
      cmd.redo();
      if (this.macro.commands.length === 0) this.dropRedo();
      this.macro.commands.push(cmd);
      this.notify();
      return true;
    }
    cmd.redo();
    this.dropRedo();
    const top = this.index > 0 ? this.entries[this.index - 1] : undefined;
    const canMerge = top !== undefined && !this.sealed && this.index !== this.cleanIndex && !top.macro;
    if (canMerge && top.commands[0].mergeWith?.(cmd) === true) {
      // A merge that lands back on the starting state is no step at all (D15).
      if (top.commands[0].isNoop()) {
        this.entries.pop();
        this.index -= 1;
      }
    } else {
      this.entries.push(new Entry(cmd.label, [cmd], false));
      this.index += 1;
    }
    this.sealed = false;
    this.notify();
    return true;
  }

  /** Opens a macro; nested calls join the outer one, whose label is kept. */
  beginMacro(label: string): void {
    if (this.macro !== null) {
      this.macro.depth += 1;
      return;
    }
    this.macro = { label, commands: [], depth: 1 };
    this.notify();
  }

  /**
   * Closes the macro opened last. When the outermost one closes, its commands become one step; a macro that ran
   * nothing records nothing. Returns true when a step was recorded.
   */
  endMacro(): boolean {
    const m = this.macro;
    if (m === null) throw new Error('endMacro() without beginMacro()');
    m.depth -= 1;
    if (m.depth > 0) return false;
    this.macro = null;
    const recorded = m.commands.length > 0;
    if (recorded) {
      this.entries.push(new Entry(m.label, m.commands, true));
      this.index += 1;
      this.sealed = false;
    }
    this.notify();
    return recorded;
  }

  get macroOpen(): boolean {
    return this.macro !== null;
  }

  /** Steps back one entry. Ignored while a macro is open (D35) or with nothing to undo. */
  undo(): void {
    if (!this.canUndo) return;
    this.index -= 1;
    this.entries[this.index].undo();
    this.sealed = true;
    this.notify();
  }

  /** Re-applies the next entry. Ignored while a macro is open (D35) or with nothing to redo. */
  redo(): void {
    if (!this.canRedo) return;
    this.entries[this.index].redo();
    this.index += 1;
    this.sealed = true;
    this.notify();
  }

  get canUndo(): boolean {
    return this.macro === null && this.index > 0;
  }

  get canRedo(): boolean {
    return this.macro === null && this.index < this.entries.length;
  }

  get undoLabel(): string | null {
    return this.index > 0 ? this.entries[this.index - 1].label : null;
  }

  get redoLabel(): string | null {
    return this.index < this.entries.length ? this.entries[this.index].label : null;
  }

  /** Number of recorded steps, done and undone. */
  get count(): number {
    return this.entries.length;
  }

  /** Number of steps currently applied. */
  get position(): number {
    return this.index;
  }

  /** True when the project is as it was at the last save/load/new (PLAN.md D13). */
  isClean(): boolean {
    return this.index === this.cleanIndex && (this.macro === null || this.macro.commands.length === 0);
  }

  /** Marks the current position as saved. */
  setClean(): void {
    this.cleanIndex = this.index;
    this.notify();
  }

  /** Forgets every step and any open macro; the stack is clean (New / Open, §6.1). */
  clear(): void {
    this.entries = [];
    this.index = 0;
    this.cleanIndex = 0;
    this.macro = null;
    this.sealed = false;
    this.notify();
  }

  /** Calls `listener` after every change of the stack's state; returns a function that unsubscribes it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Discards the redo list, once the new command has run (a command that throws changes nothing, so the redo list
   * stays valid). A saved position inside the list can no longer be reached.
   */
  private dropRedo(): void {
    if (this.index === this.entries.length) return;
    this.entries.length = this.index;
    if (this.cleanIndex > this.index) this.cleanIndex = -1;
  }

  private notify(): void {
    for (const l of [...this.listeners]) l();
  }
}
