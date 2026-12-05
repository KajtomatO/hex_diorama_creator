import { effect } from '@preact/signals';
import type { ViewScene } from '../view/scene';
import type { Store } from './store';

/**
 * Keeps the viewport in step with the session: the project on screen (the scene then follows its change events by
 * itself, §5.7), the selection and hover overlays, and the theme's background. Returns the function that stops it.
 */
export function bindView(store: Store, scene: ViewScene): () => void {
  const stops = [
    effect(() => {
      void store.projectRevision.value;
      scene.setProject(store.project.value);
    }),
    effect(() => {
      void store.projectRevision.value;
      void store.selectionRevision.value;
      scene.setSelection(store.selection.values());
    }),
    effect(() => {
      scene.setHover(store.hover.value?.hexId ?? null);
    }),
    effect(() => {
      scene.setTheme(store.theme.value);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
