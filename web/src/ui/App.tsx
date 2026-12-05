import { useEffect, useState } from 'preact/hooks';
import type { AppRuntime } from '../app/boot';
import { installFileDrop, openFromDisk } from '../app/files';
import { installShortcuts } from '../app/shortcuts';
import { openModals, StoreContext, ViewContext } from './context';
import { AboutDialog } from './dialogs/AboutDialog';
import { MessageDialog } from './dialogs/MessageDialog';
import { NewProjectDialog } from './dialogs/NewProjectDialog';
import { SaveAsDialog } from './dialogs/SaveAsDialog';
import { UnsavedDialog } from './dialogs/UnsavedDialog';
import { Header } from './Header';
import { Sidebar } from './Sidebar/Sidebar';
import { StatusStrip } from './StatusStrip';
import { Viewport } from './Viewport';

/** The store's questions and the queued warnings and errors, one modal at a time. */
function Dialogs({ runtime }: { runtime: AppRuntime }) {
  const { store } = runtime;
  const request = store.dialog.value;
  // The guard and Save As come first: they hold up an action the user is waiting on.
  if (request?.kind === 'unsaved') return <UnsavedDialog projectName={request.projectName} />;
  if (request?.kind === 'saveAs') return <SaveAsDialog suggestedName={request.suggestedName} />;
  if (store.newProjectDialog.value) return <NewProjectDialog />;
  const message = store.messages.value.find((m) => m.kind !== 'info');
  if (message) return <MessageDialog key={message.id} message={message} onClose={() => store.dismissMessage(message.id)} />;
  return null;
}

/**
 * The window (§8.1) in the sibling project's layout: the header; the viewport with the status strip under it on
 * the left; the sidebar of panels on the right; and the dialogs. Keyboard shortcuts (D33) and drag-and-drop
 * opening (D38) are installed here, paused while any modal is open.
 */
export function App({ runtime }: { runtime: AppRuntime }) {
  const { store, view, viewError } = runtime;
  const [about, setAbout] = useState(false);

  useEffect(() => installShortcuts(window, store, { openFile: () => void openFromDisk(store) }, () => openModals.value > 0), [store]);
  useEffect(() => installFileDrop(window, store, () => openModals.value > 0), [store]);

  return (
    <StoreContext.Provider value={store}>
      <ViewContext.Provider value={view}>
        <div class="shell">
          <Header onAbout={() => setAbout(true)} />
          <div class="main">
            <div class="stage">
              <Viewport viewError={viewError} />
              <StatusStrip />
            </div>
            <Sidebar />
          </div>
        </div>
        <Dialogs runtime={runtime} />
        {about ? <AboutDialog onClose={() => setAbout(false)} /> : null}
      </ViewContext.Provider>
    </StoreContext.Provider>
  );
}
