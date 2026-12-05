import { BUILD, buildTitle } from '../../app/buildInfo';
import { APP_BLURB, APP_NAME } from '../../app/version';
import { Logo } from '../icons';
import { MOUSE_LEGEND, shortcutList } from '../logic';
import { MOD } from '../platform';
import { Dialog, DialogButtons } from './Dialog';

/** §8.2 Help → About: the name and version, which build this is, and the mouse and keyboard at a glance. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [, ...detail] = buildTitle(BUILD).split('\n');
  return (
    <Dialog title={`About ${APP_NAME}`} testid="about-dialog" onCancel={onClose} wide>
      <div class="about-head">
        <span class="about-logo">
          <Logo />
        </span>
        <div>
          <strong>{APP_NAME}</strong>
          <div class="muted" data-testid="about-version">
            Version {BUILD.version}
          </div>
        </div>
      </div>
      <p class="lead">{APP_BLURB}</p>
      <p class="hint">{detail.join(' ')}</p>
      <div class="about-tables">
        <table class="keys">
          <caption>Mouse</caption>
          <tbody>
            {MOUSE_LEGEND.map(([input, action]) => (
              <tr key={input}>
                <th scope="row">{input}</th>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table class="keys">
          <caption>Keyboard</caption>
          <tbody>
            {shortcutList(MOD).map(([keys, action]) => (
              <tr key={keys}>
                <th scope="row">
                  <kbd>{keys}</kbd>
                </th>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DialogButtons>
        <button type="button" class="btn primary" data-autofocus data-testid="about-close" onClick={onClose}>
          Close
        </button>
      </DialogButtons>
    </Dialog>
  );
}
