import { messageBlocks } from './logic';

/** A message's lines as paragraphs, lists (after a line ending in ':') and mesh-check diagnostics. */
export function MessageBody({ lines }: { lines: readonly string[] }) {
  return (
    <>
      {messageBlocks(lines).map((block, i) =>
        block.kind === 'p' ? (
          <p key={i}>{block.text}</p>
        ) : block.kind === 'code' ? (
          <p key={i} class="diagnostics">
            <code>{block.text}</code>
          </p>
        ) : (
          <ul key={i}>
            {block.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}
