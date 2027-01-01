import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import * as css from './tabs.css';

/** Switches between views of the same subject inside one card. */
export function Tabs({ tabs }: { tabs: { id: string; label: ReactNode; content: ReactNode }[] }) {
  return (
    <BaseTabs.Root defaultValue={tabs[0]?.id}>
      <div className={css.wrap}>
        {/* Arrow keys switch tabs as they move focus, as before. */}
        <BaseTabs.List className={css.list} activateOnFocus>
          {tabs.map((tab) => (
            <BaseTabs.Tab key={tab.id} value={tab.id} className={css.tab}>
              {tab.label}
            </BaseTabs.Tab>
          ))}
        </BaseTabs.List>
      </div>
      {tabs.map((tab) => (
        <BaseTabs.Panel key={tab.id} value={tab.id}>
          {tab.content}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  );
}
