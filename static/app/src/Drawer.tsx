import { ActionNotice, ActionScope } from './Toast';
import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import { token } from '@atlaskit/tokens';
import { t } from './i18n';
import React, { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import Modal, {
  ModalHeader,
  ModalTitle,
  ModalBody,
  ModalFooter,
  ModalTransition,
} from '@atlaskit/modal-dialog';
import Button from '@atlaskit/button/default/button';
import IconButton from '@atlaskit/button/icon/button';
import ArrowLeftIcon from '@atlaskit/icon/core/arrow-left';
import { Inline, Stack, Text } from '@atlaskit/primitives';

export type DrawerLevel = {
  key: string;
  title: string;
  description?: string;
  content: React.ReactNode;
};

/** Alias retained for existing panel callers. */
export type SidePanelLevel = DrawerLevel;

/** Test id of the pinned panel header; styles.css adds the shared fade under its separator. */
export const DRAWER_HEADER_TEST_ID = 'ar-drawer-header';
export const SIDE_PANEL_HEADER_TEST_ID = DRAWER_HEADER_TEST_ID;

const panelInsets = cssMap({
  back: { paddingInlineEnd: token('space.100') },
  content: { paddingInline: token('space.300'), paddingBlockEnd: token('space.200') },
});
const levelStyles = cssMap({
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: '0',
  },
});
const bodyStyles = cssMap({
  root: {
    flexGrow: 1,
    minHeight: '0',
    overflowY: 'auto',
    paddingBlockStart: token('space.300'),
    paddingInline: token('space.300'),
    // 40px under the last line keeps it clear of Jira's floating Rovo button (bottom right).
    paddingBlockEnd: token('space.500'),
  },
});
const footerStyles = cssMap({
  root: {
    flexShrink: 0,
    paddingBlock: token('space.200'),
    paddingInlineStart: token('space.300'),
    paddingInlineEnd: token('space.300'),
    borderBlockStartWidth: token('border.width'),
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: token('color.border'),
    backgroundColor: token('elevation.surface.overlay'),
  },
});
const footerRowStyles = cssMap({ root: { minWidth: '0' } });

type Draft = {
  dirty: boolean;
  busy: boolean;
  preserveOnBack?: boolean;
  save?: () => Promise<void>;
};
const PanelContext = createContext<{
  register: (value: Draft) => () => void;
  close: () => void;
} | null>(null);

/** Route the header, blanket, Escape and Cancel through the same form guard. */
export function usePanelDraft(draft: Draft, fallback: () => void) {
  const panel = useContext(PanelContext);
  useLayoutEffect(() => panel?.register(draft), [panel, draft]);
  return panel?.close ?? fallback;
}

/** One ADS focus scope for all detail levels. A nested confirmation owns Escape while it is open. */
export function LevelSidePanel({
  levels,
  onBack,
  onClose,
}: {
  levels: DrawerLevel[];
  onBack: () => void;
  onClose: () => void;
}) {
  const level = levels[levels.length - 1];
  const previousLevel = useRef<string>();
  const levelBody = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const previous = previousLevel.current;
    previousLevel.current = level?.key;
    if (!level || previous === undefined || previous === level.key) return;
    const frame = window.requestAnimationFrame(() => {
      const body = levelBody.current?.querySelector<HTMLElement>('[data-ar-panel-body]');
      // A new level replaces the active form. Focus the Back control or the restored
      // first field, never an arbitrary pagination button at the bottom of the panel.
      const target =
        back.current ??
        body?.querySelector<HTMLElement>('input:not(:disabled), textarea:not(:disabled)') ??
        body;
      target?.focus({ preventScroll: true });
      if (body) body.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [level?.key]);
  const draft = useRef<Draft | null>(null);
  const [leaving, setLeaving] = useState<{ next: 'back' | 'close'; save?: Draft['save'] } | null>(
    null,
  );
  const register = (value: Draft) => {
    draft.current = value;
    return () => {
      if (draft.current === value) draft.current = null;
    };
  };
  const stay = useRef<HTMLButtonElement>(null);
  const afterDecision = useRef<null | (() => void)>(null);
  const continueAfterDecision = () => {
    const action = afterDecision.current;
    afterDecision.current = null;
    if (action) window.requestAnimationFrame(action);
  };

  const request = (next: 'back' | 'close') => {
    if (leaving || draft.current?.busy) return;
    if (draft.current?.dirty && !(next === 'back' && draft.current.preserveOnBack)) {
      setLeaving({ next, save: draft.current.save });
      return;
    }
    if (next === 'back') onBack();
    else onClose();
  };
  const close = () => request('close');
  // A Select or calendar can consume Escape while the parent remains active.
  const nestedEscape = useRef<Event | null>(null);
  const cancel = () => setLeaving(null);
  return (
    <>
      <ModalTransition>
        {level && (
          <Modal
            width={600}
            height="100%"
            onClose={(event) => {
              if ('key' in event && event.key === 'Escape') {
                const native = 'nativeEvent' in event ? event.nativeEvent : event;
                if (
                  native === nestedEscape.current ||
                  event.defaultPrevented ||
                  native.isComposing ||
                  native.repeat
                )
                  return;
              }
              close();
            }}
            shouldCloseOnOverlayClick={!leaving}
          >
            <Box data-ar-side-panel="" testId={SIDE_PANEL_HEADER_TEST_ID}>
              <ModalHeader hasCloseButton closeButtonLabel={t('adminNav.close')}>
                {levels.length > 1 ? (
                  <Box xcss={panelInsets.back}>
                    <IconButton
                      ref={back}
                      icon={ArrowLeftIcon}
                      label={t('drawer.back')}
                      appearance="subtle"
                      onClick={() => request('back')}
                    />
                  </Box>
                ) : null}
                <ModalTitle isMultiline>{level.title}</ModalTitle>
              </ModalHeader>
              {level.description ? (
                <Box xcss={panelInsets.content}>
                  <Text as="p" color="color.text.subtle">
                    {level.description}
                  </Text>
                </Box>
              ) : null}
            </Box>
            <Box
              key={level.key}
              ref={levelBody}
              xcss={levelStyles.root}
              onKeyDownCapture={(event: React.KeyboardEvent) => {
                if (
                  event.key === 'Escape' &&
                  event.target instanceof Element &&
                  event.target.closest('[aria-expanded="true"]')
                )
                  nestedEscape.current = event.nativeEvent;
              }}
            >
              <PanelContext.Provider value={{ register, close }}>
                <ActionScope>{level.content}</ActionScope>
              </PanelContext.Provider>
            </Box>
          </Modal>
        )}
      </ModalTransition>
      <ModalTransition>
        {level && leaving && (
          <Modal
            width="medium"
            onClose={cancel}
            autoFocus={stay}
            onCloseComplete={continueAfterDecision}
          >
            <ModalHeader hasCloseButton closeButtonLabel={t('adminNav.close')}>
              <ModalTitle isMultiline>{t('leave.title')}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <Text as="p">{t('leave.description', { section: level.title })}</Text>
            </ModalBody>
            <ModalFooter>
              <Inline space="space.100" alignInline="end" shouldWrap>
                <Button appearance="subtle" ref={stay} onClick={cancel}>
                  {t('leave.stay')}
                </Button>
                <Button
                  onClick={() => {
                    afterDecision.current = leaving.next === 'back' ? onBack : onClose;
                    cancel();
                  }}
                >
                  {t('leave.discard')}
                </Button>
                {leaving.save ? (
                  <Button
                    appearance="primary"
                    onClick={() => {
                      const save = leaving.save;
                      afterDecision.current = () => {
                        void save?.();
                      };
                      cancel();
                    }}
                  >
                    {t('leave.close')}
                  </Button>
                ) : null}
              </Inline>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </>
  );
}

/** Scrolling body shared by every panel level. */
export function DrawerBody({ children }: { children: React.ReactNode }) {
  return (
    <Box data-ar-panel-body="" tabIndex={-1} xcss={bodyStyles.root}>
      <Stack space="space.300">
        <ActionNotice />
        {children}
      </Stack>
    </Box>
  );
}
export const SidePanelBody = DrawerBody;

/**
 * Pinned footer: primary FIRST on the left, Cancel (subtle) immediately to its right.
 */
export function DrawerFooter({
  children,
  onCancel,
  disabled = false,
  feedback,
  cancelLabel = t('confirm.cancel'),
}: {
  children: React.ReactNode;
  onCancel?: () => void;
  disabled?: boolean;
  feedback?: React.ReactNode;
  cancelLabel?: string;
}) {
  return (
    <Box xcss={footerStyles.root}>
      <Box xcss={footerRowStyles.root}>
        <Stack space="space.100">
          {feedback}
          <Inline space="space.100" alignBlock="center" alignInline="start" shouldWrap>
            {children}
            {onCancel ? (
              <Button appearance="subtle" isDisabled={disabled} onClick={onCancel}>
                {cancelLabel}
              </Button>
            ) : null}
          </Inline>
        </Stack>
      </Box>
    </Box>
  );
}
export const SidePanelFooter = DrawerFooter;
