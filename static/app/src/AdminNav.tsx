import { t } from './i18n';
import { useId, useEffect, useRef, useState } from 'react';
import IconButton from '@atlaskit/button/icon/button';
import { NavigationPanel } from './NavigationPanel';
import CollapseIcon from '@atlaskit/icon/core/sidebar-collapse';
import ExpandIcon from '@atlaskit/icon/core/sidebar-expand';
import MenuIcon from '@atlaskit/icon/core/menu';
import { SideNavBody, SideNavHeader } from '@atlaskit/navigation-system/layout/side-nav';
import { Box, Stack } from '@atlaskit/primitives';
import { ButtonMenuItem, COLLAPSE_ELEM_BEFORE } from '@atlaskit/side-nav-items/button-menu-item';
import { MenuList } from '@atlaskit/side-nav-items/menu-list';
import { MenuSection, MenuSectionHeading } from '@atlaskit/side-nav-items/menu-section';
import { BrandHeader } from './brand';
import { NAV, navGroupLabel, navItem, type ViewId } from './routes';

/** Accessible name of the admin navigation (side panel and overlay). */
export const NAV_LABEL = 'AccessRadar';

type NavProps = {
  view: ViewId;
  onChange: (view: ViewId) => void;
  /** Item label decorator (for example the open alert count); defaults to the plain label. */
  label?: (id: ViewId, text: string) => string;
};

/**
 * Admin side navigation from @atlaskit/navigation-system (SideNavHeader, SideNavBody) and
 * @atlaskit/side-nav-items inside our own <nav>, not the SideNav slot: without the page Root the
 * slot renders display:none in a Forge iframe. The loading skeleton reserves the sidebar width
 * without mounting controls before navigation is ready. Below 64rem it leaves the layout (AdminNavOverlay).
 */
export function AdminNavFull({ view, onChange, label = (_id, text) => text }: NavProps) {
  return (
    <div className="admin-nav-full">
      <Box as="nav" aria-label={NAV_LABEL}>
        <SideNavHeader>
          <BrandHeader subtitle={t('adminNav.adminSettings')} />
        </SideNavHeader>
        <SideNavBody>
          <Stack space="space.200">
            {NAV.map((group) => (
              <MenuSection key={group.group} ariaLabel={navGroupLabel(group.group)}>
                <MenuSectionHeading>{navGroupLabel(group.group)}</MenuSectionHeading>
                <MenuList>
                  {group.items.map((item) => (
                    <ButtonMenuItem
                      key={item.id}
                      elemBefore={COLLAPSE_ELEM_BEFORE}
                      isSelected={view === item.id}
                      onClick={() => onChange(item.id)}
                    >
                      {label(item.id, navItem(item.id).label)}
                    </ButtonMenuItem>
                  ))}
                </MenuList>
              </MenuSection>
            ))}
          </Stack>
        </SideNavBody>
      </Box>
    </div>
  );
}

/**
 * Below 64rem (navigation-system's own breakpoint): a top bar with a menu button and the brand that
 * opens the same navigation as an overlay (ADS navigation panel, narrow). Choosing a page closes it;
 * ADS handles Escape, the blanket, focus lock and focus return.
 */
export function AdminNavOverlay({ view, onChange, label }: NavProps) {
  const [open, setOpen] = useState(false);
  const selected = useRef(false);
  // ADS restores the trigger after the closing animation releases the focus lock.
  const onTriggerFocus = () => {
    if (!selected.current) return;
    selected.current = false;
    const trigger = document.activeElement;
    window.requestAnimationFrame(() => {
      if (
        !document.hasFocus() ||
        document.activeElement !== trigger ||
        trigger?.closest('[inert], [aria-hidden="true"]')
      )
        return;
      const heading = document.querySelector<HTMLElement>('main h1, h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    });
  };
  return (
    <div className="admin-nav-compact">
      <IconButton
        icon={MenuIcon}
        label={t('adminNav.open')}
        appearance="subtle"
        onFocus={onTriggerFocus}
        aria-expanded={open}
        onClick={() => {
          selected.current = false;
          setOpen(true);
        }}
      />
      <BrandHeader subtitle={t('adminNav.adminSettings')} />
      <NavigationPanel
        open={open}
        close={() => setOpen(false)}
        title={NAV_LABEL}
        closeLabel={t('adminNav.close')}
      >
        <div className="admin-nav-overlay">
          <AdminNavFull
            view={view}
            label={label}
            onChange={(next) => {
              selected.current = true;
              onChange(next);
              setOpen(false);
            }}
          />
        </div>
      </NavigationPanel>
    </div>
  );
}

/** Sidebar content: the full side panel (≥1024px) and the overlay top bar (≤1023px). */
export function AdminNav(props: NavProps) {
  const [collapsed, setCollapsed] = useState(false);
  const navId = useId();
  const previous = useRef(props.view);
  useEffect(() => {
    const changed = previous.current !== props.view;
    previous.current = props.view;
    if (!changed || window.matchMedia?.('(max-width: 1023px)').matches) return;
    const origin = document.activeElement;
    if (!origin?.closest('nav')) return;
    const frame = window.requestAnimationFrame(() => {
      if (!document.hasFocus() || document.activeElement !== origin) return;
      if (origin.closest('[inert], [aria-hidden="true"]')) return;
      const heading = document.querySelector<HTMLElement>('main h1, h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.view]);
  return (
    <>
      <div className="desktop-toggle">
        <IconButton
          icon={collapsed ? ExpandIcon : CollapseIcon}
          label={t(collapsed ? 'nav.expand' : 'nav.collapse')}
          appearance="subtle"
          aria-expanded={!collapsed}
          aria-controls={navId}
          onClick={() => setCollapsed((value) => !value)}
        />
      </div>
      <div id={navId} className="desktop-navigation" hidden={collapsed}>
        <AdminNavFull {...props} />
      </div>
      <AdminNavOverlay {...props} />
    </>
  );
}
