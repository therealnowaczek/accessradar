import { token } from '@atlaskit/tokens';
import { cssMap } from '@atlaskit/css';
import { OnboardingColumns } from './OnboardingColumns';
import { OnboardingMetrics } from './OnboardingMetrics';
import { OnboardingProgress } from './OnboardingProgress';
import { OnboardingPreview } from './OnboardingPreview';
import { useStatusPolling } from './useStatusPolling';
import { ProgressButton } from './ProgressButton';
import { useStatusRetry } from './useStatusRetry';
import { Box } from '@atlaskit/primitives/compiled/box';
import { Stack } from '@atlaskit/primitives/compiled/stack';
import { t } from './i18n';
import { trServer } from './i18n/server';
import { router } from '@forge/bridge';
import Button from '@atlaskit/button/default/button';
import Heading from '@atlaskit/heading';
import { Inline, Text } from '@atlaskit/primitives';
import { useRef, useEffect, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import { call, errorText } from './api';
import { useStatus } from './data';
import { MODULE_KEYS } from './routes';
import { ToastProvider, useToast } from './Toast';
import { ErrorState, PageFrame, PageHeader, Pill, staleNotice } from './ui';
import { LinesPhantom, Phantom, SkeletonRoot } from './skeletons';

const boxSpacing = cssMap({
  panel: { padding: token('space.200') },
});

export default function GetStartedScreen() {
  return (
    <ToastProvider>
      <GetStartedBody />
    </ToastProvider>
  );
}

function GetStartedBody() {
  const status = useStatus();
  const recovery = useStatusRetry(status);
  const toast = useToast();
  const navigate = (moduleKey: string) => {
    void router
      .navigate({ target: 'module', moduleKey })
      .catch(() => toast.error(t('nav.openFailed')));
  };
  const openApp = () => navigate(MODULE_KEYS.main);
  const openConfig = () => navigate(MODULE_KEYS.config);
  const [busy, setBusy] = useState(false);
  const active = status.data?.active ?? null;
  useStatusPolling(
    Boolean(active) && !busy && !status.loading && !status.error,
    status.reload,
    status.data,
  );
  const { reload } = status;
  const waitingForSettings = Boolean(
    status.data &&
    !status.data.settingsSaved &&
    !busy &&
    !active &&
    !status.loading &&
    !status.error,
  );
  useEffect(() => {
    if (!waitingForSettings) return;
    let pending = false;
    const resume = () => {
      if (document.hidden || pending) return;
      pending = true;
      void reload().finally(() => {
        pending = false;
      });
    };
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [waitingForSettings, reload]);
  const primary = useRef<HTMLButtonElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (busy) {
      started.current = true;
      return;
    }
    if (!started.current) return;
    started.current = false;
    if (
      active &&
      primary.current &&
      (document.activeElement === document.body || document.activeElement === primary.current)
    ) {
      primary.current.focus({ preventScroll: true });
      primary.current.scrollIntoView({ block: 'nearest' });
    }
  }, [active, busy]);

  // R-8.7: an action without a form reports success and failure as toasts.
  const takeFirst = async () => {
    if (busy || active || status.loading || status.error) return;
    setBusy(true);
    try {
      const r = await call<{ created: boolean; seq: number }>('startSnapshot', {
        trigger: 'onboarding',
      });
      if (typeof r?.created !== 'boolean' || !Number.isSafeInteger(r.seq) || r.seq < 1)
        throw new Error(t('api.unexpectedResponse'));
      toast.success(
        r.created
          ? t('shared.snapshotStarted', { seq: r.seq })
          : t('shared.snapshotAlreadyRunning', { seq: r.seq }),
      );
      await status.reload();
    } catch (e) {
      toast.error(t('getStarted.snapshotCouldNotStart'), errorText(e));
      await status.reload();
    } finally {
      setBusy(false);
    }
  };

  const header = <PageHeader title={t('getStarted.getStartedWithAccessradar')} />;
  if (recovery.message && !status.data)
    return (
      <PageFrame header={header}>
        <ErrorState
          title={t('getStarted.checklistUnavailable')}
          {...recovery}
          message={recovery.message}
        />
      </PageFrame>
    );
  if (!status.data)
    return (
      <PageFrame header={header}>
        <SkeletonRoot>
          <OnboardingColumns>
            {[1, 2].map((n) => (
              <Box xcss={boxSpacing.panel} key={n}>
                <Stack space="space.200">
                  <Phantom width="70%" height={24} />
                  <Phantom height={6} radius="full" />
                  <LinesPhantom lines={3} />
                  <Phantom width={144} height={32} />
                </Stack>
              </Box>
            ))}
          </OnboardingColumns>
        </SkeletonRoot>
      </PageFrame>
    );
  const { latest, settingsSaved, lastAttempt } = status.data;
  const failed = !active && lastAttempt?.status === 'failed' ? lastAttempt : null;
  const partial = latest?.status === 'partial';
  const stats = latest ? latest.stats : { project: 28, group: 46, person: 312 };
  const completed = [Boolean(latest), settingsSaved];
  const configure = !settingsSaved && !latest && !active;
  const message = active
    ? active.progress?.step === 'QUEUED' || active.status === 'queued'
      ? t('shared.snapshotQueued', { seq: active.seq })
      : active.progress?.message
        ? t('getStarted.snapshotRunningWithMessage', {
            seq: active.seq,
            message: trServer(active.progress.message),
          })
        : t('getStarted.snapshotRunningLeavePage', { seq: active.seq })
    : null;
  const takeLabel = t('getStarted.takeTheFirstSnapshot');
  const startBlocked = busy || status.loading || Boolean(status.error);
  return (
    <PageFrame header={header} notice={staleNotice(status)}>
      <OnboardingColumns>
        <Box xcss={boxSpacing.panel}>
          <Stack space="space.200">
            <Heading size="medium" as="h2">
              {t('getStarted.whoHasAccessToWhatIn')}
            </Heading>
            <OnboardingProgress
              labels={[t('getStarted.connected'), t('alerts.snapshot'), t('nav.settings.label')]}
              completed={completed}
              doneLabel={t('getStarted.done')}
              current={latest ? 3 : 2}
              caption={t('getStarted.stepsComplete', {
                done: completed.filter(Boolean).length,
                total: completed.length,
              })}
            />
            <Box role="status">
              <Text as="p" color="color.text.subtle">
                {message ??
                  (latest && !partial
                    ? t('getStarted.theFirstSnapshotIsReadyExplore')
                    : configure
                      ? t('getStarted.permissionSchemesSpaceRolesGroupsApplication')
                      : t('getStarted.theFirstSnapshotGivesYouThe'))}
              </Text>
            </Box>
            {failed ? (
              <SectionMessage
                appearance="error"
                iconLabel={t('message.error')}
                title={t('overview.snapshotFailed', { seq: failed.seq })}
                headingLevel="h2"
              >
                {t('overview.theCollectorStoppedTryAgainCompleted')}
              </SectionMessage>
            ) : null}
            <Inline space="space.100" shouldWrap>
              <ProgressButton
                ref={primary}
                appearance="primary"
                busy={busy}
                isDisabled={!latest && !active && startBlocked}
                onClick={latest || active ? openApp : takeFirst}
              >
                {latest || active ? t('getStarted.openAccessradar') : takeLabel}
              </ProgressButton>
              {!settingsSaved ? (
                <Button onClick={openConfig}>{t('getStarted.openSettings')}</Button>
              ) : null}
            </Inline>
          </Stack>
        </Box>
        <OnboardingPreview
          source={latest ? 'user' : 'example'}
          label={t(latest ? 'getStarted.userData' : 'getStarted.example')}
          title={t('alerts.snapshot')}
        >
          {partial && latest ? (
            <Pill tone="warning">{t('shared.snapshotPartial', { seq: latest.seq })}</Pill>
          ) : null}
          <OnboardingMetrics
            rows={[
              [t('nav.explore-projects.label'), stats?.project ?? '—'],
              [t('nav.explore-groups.label'), stats?.group ?? '—'],
              [t('nav.explore-people.label'), stats?.person ?? '—'],
            ]}
          />
        </OnboardingPreview>
      </OnboardingColumns>
    </PageFrame>
  );
}
