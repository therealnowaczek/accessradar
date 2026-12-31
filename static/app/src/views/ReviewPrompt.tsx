import { useLayoutEffect, useRef, useState } from 'react';
import { router } from '@forge/bridge';
import { ProgressButton } from '../ProgressButton';
import LinkButton from '@atlaskit/button/link';
import Heading from '@atlaskit/heading';
import { Box, Inline, Stack, Text } from '@atlaskit/primitives';
import { call } from '../api';
import { t } from '../i18n';

export const APP_NAME = 'AccessRadar';

type Answer = 'dismissed' | 'done';

export function ReviewPromptMessage({
  url,
  onAnswer,
  saving = null,
  open = (u: string) => router.open(u),
}: {
  url: string;
  saving?: Answer | 'retry' | 'write' | null;
  onAnswer: (answer: Answer, trigger: HTMLElement, action?: 'write') => void;
  open?: (url: string) => Promise<void>;
}) {
  const appName = APP_NAME;
  return (
    <Stack space="space.050">
      <Heading size="xsmall" as="h2">
        {t('reviewPrompt.title', { appName })}
      </Heading>
      <Text as="p" color="color.text.subtle">
        {t('reviewPrompt.body', { appName })}
      </Text>
      <Inline space="space.050" shouldWrap>
        <LinkButton
          aria-disabled={!!saving}
          href={url}
          onClick={async (event) => {
            event.preventDefault();
            const trigger = event.currentTarget;
            try {
              await open(url);
            } catch {
              // Forge rejects the request when the user cancels.
              return;
            }
            onAnswer('done', trigger, 'write');
          }}
        >
          {t('reviewPrompt.open')}
        </LinkButton>
        <ProgressButton
          aria-disabled={!!saving}
          appearance="subtle"
          busy={saving === 'done'}
          onClick={(event) => onAnswer('done', event.currentTarget)}
        >
          {t('reviewPrompt.alreadyDone')}
        </ProgressButton>
        <ProgressButton
          aria-disabled={!!saving}
          appearance="subtle"
          busy={saving === 'dismissed'}
          onClick={(event) => onAnswer('dismissed', event.currentTarget)}
        >
          {t('reviewPrompt.dismiss')}
        </ProgressButton>
      </Inline>
    </Stack>
  );
}

export function ReviewPrompt({ url }: { url: string }) {
  const [hidden, setHidden] = useState(false);
  const pending = useRef(false);
  const retryRef = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState<Answer | 'retry' | 'write' | null>(null);
  const [failed, setFailed] = useState<Answer | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const prompt = useRef<HTMLDivElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  const focusRetry = useRef(false);
  useLayoutEffect(() => {
    if (confirmed) confirmation.current?.focus();
    if (focusRetry.current && !saving) {
      focusRetry.current = false;
      retryRef.current?.focus();
    }
  }, [confirmed, failed, saving]);
  if (confirmed)
    return (
      <Box ref={confirmation} tabIndex={-1} onBlur={() => setConfirmed(false)}>
        <Text as="p" color="color.text.subtle">
          {t('reviewPrompt.hidden')}
        </Text>
      </Box>
    );
  if (hidden) return null;
  const openListing = async (target: string) => {
    if (pending.current) throw new Error('Already pending');
    pending.current = true;
    try {
      await router.open(target);
    } finally {
      pending.current = false;
    }
  };
  const answer = async (
    choice: Answer,
    trigger: HTMLElement,
    action: Answer | 'retry' | 'write' = choice,
  ) => {
    if (pending.current) return;
    pending.current = true;
    setSaving(action);
    try {
      const result = await call<{ state: Answer }>('answerReviewPrompt', { choice });
      if (result?.state !== choice) throw new Error();
      setConfirmed(document.hasFocus() && !!prompt.current?.contains(document.activeElement));
      setHidden(true);
    } catch {
      focusRetry.current = document.hasFocus() && document.activeElement === trigger;
      setFailed(choice);
    } finally {
      pending.current = false;
      setSaving(null);
    }
  };
  return (
    <Stack ref={prompt} space="space.050" testId="review-prompt">
      <ReviewPromptMessage
        url={url}
        open={openListing}
        saving={saving}
        onAnswer={(choice, trigger, action) => void answer(choice, trigger, action)}
      />
      {failed ? (
        <Inline alignBlock="center" space="space.100" shouldWrap>
          <Box role="alert">
            <Text color="color.text.danger">{t('reviewPrompt.failed')}</Text>
          </Box>
          <ProgressButton
            ref={retryRef}
            aria-disabled={!!saving}
            busy={saving === 'retry'}
            onClick={(event) => void answer(failed, event.currentTarget, 'retry')}
          >
            {t('ui.tryAgain')}
          </ProgressButton>
        </Inline>
      ) : null}
    </Stack>
  );
}
