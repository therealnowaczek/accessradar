import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
import '@atlaskit/css-reset';
import { view } from '@forge/bridge';
import { StrictMode, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import SectionMessage from '@atlaskit/section-message';
import { Text } from '@atlaskit/primitives';
import { setContextTimeZone, setFormatLocale } from './format';
import { loadLocale, t } from './i18n';
import { initialView, navItem, screenFor } from './routes';
import { AdminPhantom, AppPhantom, PagePhantom } from './skeletons';
import { ErrorState } from './ui';
import './styles.css';

// Each Forge module needs one screen, so the other is not downloaded or parsed.
const AdminScreen = lazy(() => import('./AdminScreen'));
const GetStartedScreen = lazy(() => import('./GetStartedScreen'));
const ProjectReviewScreen = lazy(() => import('./ProjectReviewScreen'));

export type ForgeContext = {
  moduleKey?: string;
  localId?: string;
  siteUrl?: string;
  /** Time zone from the user's Jira profile; every displayed date uses it. */
  timezone?: string;
  /** Locale from the user's Jira profile (e.g. "en_US"); displayed date formats follow it. */
  locale?: string;
  /** Present on licensed (production) installs; absent on development and staging. */
  license?: { active?: boolean } | null;
};

/**
 * The language always follows the user's Jira settings (`context.locale`) with English as the
 * fallback; there is no in-app language picker anywhere.
 */

function App() {
  const [, setStartupLanguage] = useState<string>();
  const [context, setContext] = useState<ForgeContext | null>(null);
  const [error, setError] = useState(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  const profileLocale = useRef<string | undefined>(undefined);
  const followRetry = useRef(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const load = () => {
    if (retrying) return;
    setRetrying(true);
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    let current = true;
    let request = 0;
    async function applyLanguage(language: string | undefined, startup = false) {
      const id = ++request;
      const isCurrent = () => current && id === request;
      const locale = await loadLocale(language, isCurrent);
      if (!isCurrent()) return;
      if (startup) setStartupLanguage(locale);
      document.documentElement.lang = ['pt-BR', 'zh-CN', 'zh-TW'].includes(locale)
        ? locale
        : locale.split('-')[0]!;
    }
    async function showError() {
      await applyLanguage(profileLocale.current ?? navigator.language);
      if (current) {
        setRetrying(false);
        setError(true);
      }
    }
    let expired = false;
    const timeout = window.setTimeout(() => {
      expired = true;
      void showError();
    }, 20_000);
    async function readProfile() {
      try {
        async function readContext() {
          const result = (await view.getContext()) as ForgeContext;
          if (!result.moduleKey) {
            if (current && !expired && result.locale) profileLocale.current = result.locale;
            throw new Error('Missing module key');
          }
          return result;
        }
        let next: ForgeContext;
        try {
          next = await readContext();
        } catch {
          if (!current || expired) return;
          next = await readContext();
        }
        if (!current || expired) return;
        window.clearTimeout(timeout);
        await applyLanguage(next.locale);
        if (!current) return;
        setContextTimeZone(next.timezone);
        setFormatLocale(next.locale);
        followRetry.current =
          retryButton.current !== null &&
          document.activeElement === retryButton.current &&
          document.hasFocus();
        setRetrying(false);
        setError(false);
        setContext(next);
      } catch {
        if (!current || expired) return;
        window.clearTimeout(timeout);
        await showError();
      }
    }
    if (attempt === 0) void applyLanguage(navigator.language, true);
    void readProfile();
    return () => {
      window.clearTimeout(timeout);
      current = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (!context || !followRetry.current) return;
    const observer = new window.MutationObserver(focusHeading);
    function stop() {
      observer.disconnect();
      document.removeEventListener('keydown', stop, true);
      document.removeEventListener('pointerdown', stop, true);
    }
    function focusHeading() {
      if (document.activeElement !== document.body) return stop();
      if (document.querySelector('[aria-busy="true"]')) return;
      const heading = document.querySelector<HTMLElement>('h1');
      if (!heading) return;
      stop();
      heading.tabIndex = -1;
      heading.focus();
    }
    document.addEventListener('keydown', stop, true);
    document.addEventListener('pointerdown', stop, true);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    });
    focusHeading();
    return stop;
  }, [context]);
  useEffect(() => {
    // Sync Atlassian design tokens (light/dark) with the host product theme.
    void view.theme.enable().catch(() => {
      // Keep ADS tokens available while the host theme is unavailable.
      return setGlobalTheme({ colorMode: 'auto', light: 'light', dark: 'dark' });
    });
  }, []);
  if (error)
    return (
      <main>
        <ErrorState
          title={t('main.accessradarCouldNotStart')}
          message={t('ui.panelRecovery')}
          retry={load}
          retryRef={retryButton}
          retrying={retrying}
          headingLevel="h1"
        />
      </main>
    );
  // Full-screen-shaped skeleton until the context arrives (never a full-page spinner).
  if (!context) return <AppPhantom />;
  if (context.license && context.license.active !== true) {
    return (
      <main>
        <SectionMessage
          appearance="warning"
          iconLabel={t('message.warning')}
          title={t('main.licenseTitle')}
          headingLevel="h1"
        >
          <Text as="p">{t('main.licenseBody')}</Text>
        </SectionMessage>
      </main>
    );
  }
  const kind = screenFor(context.moduleKey);
  const screen =
    kind === 'get-started' ? (
      <GetStartedScreen />
    ) : kind === 'project' ? (
      <ProjectReviewScreen />
    ) : (
      <AdminScreen context={context} />
    );
  const first = navItem(initialView(context.moduleKey));
  const fallback =
    kind === 'get-started' ? (
      <PagePhantom
        title={t('getStarted.getStartedWithAccessradar')}
        description={t('getStarted.threeStepsToYourFirstAccess')}
      />
    ) : kind === 'project' ? (
      <PagePhantom
        title={t('projectReview.accessReview')}
        description={t('projectReview.reviewWhoHasKeyPermissionsIn')}
      />
    ) : (
      <AdminPhantom title={first.title} description={first.description} />
    );
  return <Suspense fallback={fallback}>{screen}</Suspense>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
