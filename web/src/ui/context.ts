import { signal } from '@preact/signals';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { ViewHandle } from '../app/boot';
import type { Store } from '../app/store';

export const StoreContext = createContext<Store | null>(null);

/** The session every component renders from (src/app/README.md). */
export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('A component that reads the store must sit inside StoreContext.');
  return store;
}

/** The 3D view, or null where WebGL could not start. */
export const ViewContext = createContext<ViewHandle | null>(null);

export function useView(): ViewHandle | null {
  return useContext(ViewContext);
}

/**
 * How many of the UI's own modal dialogs are open (Set Level, Rename color, About, messages). The keyboard
 * shortcuts stand still meanwhile, as they do for the store's own dialogs.
 */
export const openModals = signal(0);
