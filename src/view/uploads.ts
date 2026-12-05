import type { BufferAttribute } from 'three';

/**
 * What of one vertex attribute the next draw must send to the GPU (DESIGN.md §5.7, PLAN.md D11): the whole
 * buffer, or only the ranges of the hexes that changed.
 *
 * three.js uploads the whole buffer when an attribute that needs an update has no update ranges, and only the
 * listed ranges when it has some. So once a whole-buffer write is waiting for the next draw, a per-hex write in
 * the same frame must not add a range, or the earlier write would never reach the GPU. {@link uploaded} is called
 * after each draw.
 */
export class AttributeUploads {
  private fullPending = false;

  /** @param floatsPerHex the attribute's floats per hex: the hex `k` owns `[k * floatsPerHex, (k + 1) * floatsPerHex)`. */
  constructor(
    readonly attribute: BufferAttribute,
    private readonly floatsPerHex: number,
  ) {}

  /** The whole array was rewritten. */
  markAll(): void {
    this.fullPending = true;
    this.attribute.clearUpdateRanges();
    this.attribute.needsUpdate = true;
  }

  /** The ranges of these hexes were rewritten. */
  markHexes(hexes: readonly number[]): void {
    if (hexes.length === 0) return;
    if (!this.fullPending) for (const k of hexes) this.attribute.addUpdateRange(k * this.floatsPerHex, this.floatsPerHex);
    this.attribute.needsUpdate = true;
  }

  /** The renderer has drawn, so it has sent what was marked. */
  uploaded(): void {
    this.fullPending = false;
  }

  /** Whether a whole-buffer upload is waiting for the next draw. */
  get wholePending(): boolean {
    return this.fullPending;
  }
}
