import Heading from '@atlaskit/heading';
import React, {
  createContext,
  useEffect,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AutoDismissFlag } from '@atlaskit/flag';
import { FlagGroup } from '@atlaskit/flag/flag-group';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { Text } from '@atlaskit/primitives';
import { t } from './i18n';

type Notice = { title: string; description?: string };
type Toaster = {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
};

const ToastContext = createContext<Toaster>({ success: () => undefined, error: () => undefined });
const NoticeContext = createContext<{ notice?: Notice; close: () => void }>({
  close: () => undefined,
});

export function useToast() {
  return useContext(ToastContext);
}

/** Errors belong to the current page or panel, independent of the global success flag. */
export function ActionScope({ children }: { children: React.ReactNode }) {
  const { success: announce } = useToast();
  const [notice, setNotice] = useState<Notice>();
  const actions = useMemo<Toaster>(
    () => ({
      success: (title, description) => {
        setNotice(undefined);
        announce(title, description);
      },
      error: (title, description) => setNotice({ title, description }),
    }),
    [announce],
  );
  const context = useMemo(() => ({ notice, close: () => setNotice(undefined) }), [notice]);
  return (
    <ToastContext.Provider value={actions}>
      <NoticeContext.Provider value={context}>{children}</NoticeContext.Provider>
    </ToastContext.Provider>
  );
}

export function ActionNotice({ page = false }: { page?: boolean }) {
  const { notice, close } = useContext(NoticeContext);
  if (!notice) return null;
  return (
    <div className={page ? 'page-notice' : undefined}>
      <SectionMessage
        appearance="error"
        iconLabel={t('message.error')}

        actions={<SectionMessageAction onClick={close}>{t('adminNav.close')}</SectionMessageAction>}
      >
        <div role="alert">
          <Heading as="h2" size="small">
            {notice.title}
          </Heading>
          <Text as="p">{notice.description || t('shared.tryAgainInAMoment')}</Text>
        </div>
      </SectionMessage>
    </div>
  );
}

/** Only success is transient. Use the named ADS group to localize its screen-reader heading. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [flag, setFlag] = useState<(Notice & { id: number }) | null>(null);
  const sequence = useRef(0);
  const toast = useMemo<Toaster>(
    () => ({
      success: (title, description) => setFlag({ title, description, id: ++sequence.current }),
      error: () => undefined,
    }),
    [],
  );
  const dismiss = useCallback(
    (id: string | number) => setFlag((old) => (old?.id === id ? null : old)),
    [],
  );
  // The next interaction takes precedence over a non-actionable success receipt.
  // Never dismiss the separate, persistent error message this way.
  useEffect(() => {
    if (!flag) return;
    const clear = () => dismiss(flag.id);
    const over = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-testid="ar-success"]')) clear();
    };
    document.addEventListener('keydown', clear, true);
    document.addEventListener('pointerdown', clear, true);
    document.addEventListener('pointermove', over, true);
    return () => {
      document.removeEventListener('keydown', clear, true);
      document.removeEventListener('pointerdown', clear, true);
      document.removeEventListener('pointermove', over, true);
    };
  }, [flag, dismiss]);
  return (
    <ToastContext.Provider value={toast}>
      <ActionScope>{children}</ActionScope>
      <FlagGroup label={t('toast.notifications')} onDismissed={dismiss}>
        {flag
          ? [
              <AutoDismissFlag
                key={flag.id}
                testId="ar-success"
                id={flag.id}
                title={flag.description ? flag.title + ' · ' + flag.description : flag.title}
                appearance="success"
                headingLevel={2}
              />,
            ]
          : []}
      </FlagGroup>
    </ToastContext.Provider>
  );
}
