import { useStore } from '../context';
import { ExportBox } from '../ExportBox';
import { Chevron } from '../icons';
import { ColorsSection } from './ColorsSection';
import { ProjectSection } from './ProjectSection';
import { Section } from './Section';
import { ToolsSection } from './ToolsSection';

/**
 * The right-hand sidebar, as the sibling project's: Tools, Colors and Project as foldable sections (the panel
 * toggles of §8.1), Export pinned at the foot, and a tab on its left edge that hides the whole sidebar. The
 * layout is remembered between visits.
 */
export function Sidebar() {
  const store = useStore();
  const collapsed = store.layout.value.sidebarCollapsed;
  return (
    <aside class={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="Panels" data-testid="sidebar">
      <button
        type="button"
        class="collapse-tab"
        data-testid="sidebar-toggle"
        aria-label={collapsed ? 'Show the panels' : 'Hide the panels'}
        title={collapsed ? 'Show the panels' : 'Hide the panels'}
        aria-expanded={!collapsed}
        onClick={() => store.setSidebarCollapsed(!collapsed)}
      >
        <span style={{ transform: collapsed ? 'rotate(180deg)' : undefined, display: 'grid' }}>
          <Chevron />
        </span>
      </button>
      {collapsed ? null : (
        <>
          <div class="sections" data-testid="sections">
            <Section id="tools" panel="tools" title="Tools">
              <ToolsSection />
            </Section>
            <Section id="colors" panel="colors" title="Colors" extra={<span class="count">{store.paletteColors.value.length}</span>}>
              <ColorsSection />
            </Section>
            <Section id="project" panel="settings" title="Project">
              <ProjectSection />
            </Section>
          </div>
          <ExportBox />
        </>
      )}
    </aside>
  );
}
