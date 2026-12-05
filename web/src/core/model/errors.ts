/**
 * Raised when a value would break one of the domain model's invariants (DESIGN.md §4). The model checks before it
 * changes anything, so a throw always leaves the project as it was. Messages name the offending field or cell.
 */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
