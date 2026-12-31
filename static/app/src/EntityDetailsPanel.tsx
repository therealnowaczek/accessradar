import { useLayoutEffect, useRef, type ReactNode } from 'react';
import IconButton from '@atlaskit/button/icon/button';
import Heading from '@atlaskit/heading';
import Cross from '@atlaskit/icon/core/cross';
import Up from '@atlaskit/icon/core/arrow-up';
import Down from '@atlaskit/icon/core/arrow-down';
import { resolveIcon } from './resolveIcon';

type Props = {
  title: string;
  current: string;
  recordKey?: string;
  children: ReactNode;
  previousLabel: string;
  nextLabel: string;
  closeLabel: string;
  previous?: () => void;
  next?: () => void;
  close: () => void;
  busy?: boolean;
};

export function EntityDetailsPanel({
  title,
  current,
  recordKey = current,
  children,
  previousLabel,
  nextLabel,
  closeLabel,
  previous,
  next,
  close,
  busy,
}: Props) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [recordKey]);
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={title}
      className="finding-panel section-stack"
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          !document.querySelector('[role=dialog], [role=listbox], [role=menu]')
        ) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="finding-panel-header">
        <div aria-live="polite" aria-atomic="true">
          <Heading size="medium">
            {title}
            <span className="panel-announcement"> {current}</span>
          </Heading>
        </div>
        <div className="panel-controls">
          <IconButton
            appearance="subtle"
            label={previousLabel}
            icon={resolveIcon(Up)}
            aria-disabled={!previous || busy || undefined}
            onClick={busy ? undefined : previous}
          />
          <IconButton
            appearance="subtle"
            label={nextLabel}
            icon={resolveIcon(Down)}
            aria-disabled={!next || busy || undefined}
            onClick={busy ? undefined : next}
          />
          <IconButton
            appearance="subtle"
            icon={resolveIcon(Cross)}
            label={closeLabel}
            onClick={close}
          />
        </div>
      </div>
      {children}
    </aside>
  );
}
