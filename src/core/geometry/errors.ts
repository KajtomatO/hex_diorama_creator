/**
 * Raised when the export geometry cannot become a valid printable mesh (DESIGN.md §10). `diagnostics` is the
 * one-line mesh report (watertight, winding, open edges, bodies, Euler number) shown to the user.
 */
export class GeometryError extends Error {
  readonly diagnostics: string;

  constructor(message: string, diagnostics = '') {
    super(message);
    this.name = 'GeometryError';
    this.diagnostics = diagnostics;
  }
}
