import { token } from '@atlaskit/tokens';
import { OptionPicker } from '../OptionPicker';
import { SectionChoice } from '../SectionChoice';
import { EditForm } from '../EditForm';
import { MultiChoice } from '../MultiChoice';
import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { Inline, Stack, Text } from '@atlaskit/primitives';
import Button from '@atlaskit/button/default/button';
import { ErrorMessage } from '@atlaskit/form';
import { RadioGroup } from '@atlaskit/radio';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import {
  call,
  errorText,
  type EditionView,
  type Settings,
  type SettingsView as SettingsDto,
} from '../api';
import { Section } from '../components';
import { useCall } from '../data';
import { LevelSidePanel, type DrawerLevel } from '../Drawer';
import {
  formatLocal,
  permissionLabel,
  SELECTABLE_PERMISSIONS,
  scheduleStart,
  timeZone,
  getFormatLocale,
} from '../format';
import { t } from '../i18n';
import { navItem } from '../routes';
import { useApp } from '../shared';
import { useToast } from '../Toast';
import {
  Details,
  ErrorState,
  FormField,
  PageFrame,
  PageHeader,
  Pill,
  PlanNote,
  RadioField,
  ToggleField,
  staleNotice,
} from '../ui';
import { DetailsPhantom, LinesPhantom, Phantom, SkeletonRoot } from '../skeletons';
import { SpikePanel } from './SpikePanel';

type Opt<T = string> = { label: string; value: T };

/** "09:00" for a UTC hour (wraps at 24). */
const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

/** Weekday name for 1 (Monday) to 7 (Sunday). */
function weekdayName(day: number): string {
  const keys = [
    'settings.weekdayMonday',
    'settings.weekdayTuesday',
    'settings.weekdayWednesday',
    'settings.weekdayThursday',
    'settings.weekdayFriday',
    'settings.weekdaySaturday',
    'settings.weekdaySunday',
  ] as const;
  return t(keys[day - 1] ?? keys[0]);
}

function localHour(hourUtc: number, weekday?: number) {
  const { time, dayOffset } = scheduleStart(hourUtc, weekday);
  if (!dayOffset) return time;
  const day =
    weekday === undefined
      ? t(dayOffset < 0 ? 'settings.previousDay' : 'settings.nextDay')
      : weekdayName(((weekday - 1 + dayOffset + 7) % 7) + 1);
  return t('settings.localDayTime', { day, time });
}

/**
 * The schedule as the scheduler applies it: an hourly tick starts the snapshot during the
 * configured UTC hour (so within that hour, not on the minute). Values are the effective ones
 * from the server (Standard runs a saved daily schedule weekly).
 */
function scheduleText(s: Settings): string {
  if (s.frequency === 'off') return t('settings.offManualSnapshotsOnly');
  const vars = {
    from: hh(s.hourUtc),
    to: hh(s.hourUtc + 1),
    local: localHour(s.hourUtc, s.frequency === 'weekly' ? s.weekday : undefined),
    zone: timeZone(),
  };
  return s.frequency === 'daily'
    ? t('settings.scheduleDaily', vars)
    : t('settings.scheduleWeekly', { ...vars, day: weekdayName(s.weekday) });
}

type Saver = (patch: Partial<Settings>, fallback?: 'me' | 'off') => Promise<void>;

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  hint,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  hint?: string;
}) {
  // R-9.2: an out-of-range value is flagged inline under the field (the server still validates).
  const invalid = !Number.isInteger(value) || value < min || value > max;
  return (
    <FormField
      label={label}
      helper={
        hint ??
        t('settings.betweenMinAndMax', {
          min: min.toLocaleString(getFormatLocale()),
          max: max.toLocaleString(getFormatLocale()),
        })
      }
    >
      {(id, helperId) => (
        <>
          <Textfield
            isCompact
            id={id}
            type="number"
            min={min}
            max={max}
            value={Number.isFinite(value) ? String(value) : ''}
            aria-invalid={invalid}
            aria-describedby={invalid ? id + '-error' : helperId}
            isInvalid={invalid}
            onChange={(e) => onChange((e.target as HTMLInputElement).valueAsNumber)}
          />
          {invalid ? (
            <Box id={id + '-error'}>
              <ErrorMessage iconLabel={t('message.error')}>
                {t('settings.wholeNumber', {
                  min: min.toLocaleString(getFormatLocale()),
                  max: max.toLocaleString(getFormatLocale()),
                })}
              </ErrorMessage>
            </Box>
          ) : null}
        </>
      )}
    </FormField>
  );
}

function ScheduleForm({
  s,
  save,
  cancel,
  advanced,
}: {
  s: Settings;
  save: Saver;
  cancel: () => void;
  advanced: boolean;
}) {
  const [frequency, setFrequency] = useState(s.frequency);
  const [hourUtc, setHour] = useState(s.hourUtc);
  const [weekday, setWeekday] = useState(s.weekday);
  const hours: Opt<number>[] = Array.from({ length: 24 }, (_, h) => ({
    value: h,
    label: t('settings.hourUtcLocal', {
      hour: hh(h),
      local: localHour(h, frequency === 'weekly' ? weekday : undefined),
    }),
  }));
  const days: Opt<number>[] = Array.from({ length: 7 }, (_, i) => ({
    label: weekdayName(i + 1),
    value: i + 1,
  }));
  return (
    <EditForm
      dirty={frequency !== s.frequency || hourUtc !== s.hourUtc || weekday !== s.weekday}
      onCancel={cancel}
      onSave={() => save({ frequency, hourUtc, weekday })}
    >
      <RadioField label={t('campaigns.frequency')}>
        <RadioGroup
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as Settings['frequency'])}
          options={[
            ...(advanced
              ? [{ name: 'frequency', value: 'daily', label: t('settings.daily') }]
              : []),
            { name: 'frequency', value: 'weekly', label: t('settings.weekly') },
            { name: 'frequency', value: 'off', label: t('settings.offManualSnapshotsOnly') },
          ]}
        />
      </RadioField>
      {!advanced ? <PlanNote benefit={t('planGate.schedules')} /> : null}
      {frequency !== 'off' ? (
        <>
          {frequency === 'weekly' ? (
            <FormField label={t('settings.day')}>
              {(id) => (
                <OptionPicker<Opt<number>>
                  aria-label={t('settings.day')}
                  inputId={id}
                  options={days}
                  value={days.find((d) => d.value === weekday)}
                  onChange={(o) => o && setWeekday(o.value)}
                />
              )}
            </FormField>
          ) : null}
          <FormField
            label={t('settings.startTime')}
            helper={
              <>
                {t('settings.localStart', {
                  zone: timeZone(),
                  local: localHour(hourUtc, frequency === 'weekly' ? weekday : undefined),
                })}{' '}
                {t('settings.pickAQuietHourCollectionShares')}
              </>
            }
          >
            {(id, helperId) => (
              <OptionPicker<Opt<number>>
                aria-label={t('settings.startTime')}
                inputId={id}
                aria-describedby={helperId}
                selectedLabel={(option) => t('settings.utcHour', { hour: hh(option.value) })}
                options={hours}
                value={hours.find((h) => h.value === hourUtc)}
                onChange={(o) => o && setHour(o.value)}
              />
            )}
          </FormField>
        </>
      ) : null}
    </EditForm>
  );
}

function KeyPermissionsForm({ s, save, cancel }: { s: Settings; save: Saver; cancel: () => void }) {
  const options: Opt[] = SELECTABLE_PERMISSIONS.map((value) => ({
    value,
    label: permissionLabel(value),
  }));
  const [value, setValue] = useState<Opt[]>(
    s.keyPermissions.map((k) => ({ value: k, label: permissionLabel(k) })),
  );
  return (
    <EditForm
      dirty={value.map((o) => o.value).join() !== s.keyPermissions.join()}
      onCancel={cancel}
      onSave={() =>
        value.length
          ? save({ keyPermissions: value.map((o) => o.value) })
          : Promise.reject(new Error(t('settings.pickAtLeastOnePermission')))
      }
    >
      <FormField
        label={t('settings.keyPermissionsUpTo20')}
        helper={t('settings.usedByReviewsChangeReportsThe')}
      >
        {(id, helperId) => (
          <>
            <MultiChoice
              inputId={id}
              label={t('settings.keyPermissionsUpTo20')}
              selected={value}
              invalid={!value.length}
              max={20}
              options={options}
              descriptionId={value.length ? helperId : id + '-error'}
              onChange={setValue}
            />
            {/* R-9.2: the field's own error sits under the field. */}
            {!value.length ? (
              <Box id={id + '-error'}>
                <ErrorMessage iconLabel={t('message.error')}>
                  {t('settings.pickAtLeastOnePermission')}
                </ErrorMessage>
              </Box>
            ) : null}
          </>
        )}
      </FormField>
    </EditForm>
  );
}

function RetentionForm({
  s,
  save,
  cancel,
  advanced,
}: {
  s: Settings;
  save: Saver;
  cancel: () => void;
  advanced: boolean;
}) {
  const [days, setDays] = useState(s.retentionDays);
  const max = advanced ? 3650 : 90;
  return (
    <EditForm
      dirty={days !== s.retentionDays}
      onCancel={cancel}
      onSave={() => save({ retentionDays: days })}
    >
      <NumberField
        label={t('settings.keepSnapshotsForDays')}
        value={days}
        onChange={setDays}
        min={30}
        max={max}
        hint={t('settings.retentionHint', { min: 30, max })}
      />
      {!advanced ? <PlanNote benefit={t('planGate.history')} /> : null}
    </EditForm>
  );
}

function CollectionForm({ v, save, cancel }: { v: SettingsDto; save: Saver; cancel: () => void }) {
  const s = v.settings;
  const [groupMembers, setGroupMembers] = useState(s.groupMembers);
  const [budget, setBudget] = useState(s.hourlyPointBudget);
  const [fallback, setFallback] = useState(v.fallbackEnabled);
  return (
    <EditForm
      dirty={
        groupMembers !== s.groupMembers ||
        budget !== s.hourlyPointBudget ||
        fallback !== v.fallbackEnabled
      }
      onCancel={cancel}
      onSave={() =>
        save(
          { groupMembers, hourlyPointBudget: budget },
          fallback === v.fallbackEnabled ? undefined : fallback ? 'me' : 'off',
        )
      }
    >
      <RadioField label={t('settings.groupMembers')}>
        <RadioGroup
          value={groupMembers}
          onChange={(e) => setGroupMembers(e.target.value as Settings['groupMembers'])}
          options={[
            {
              name: 'members',
              value: 'referenced',
              label: t('settings.groupsThatGrantAccessRecommendedFewer'),
            },
            { name: 'members', value: 'all', label: t('settings.everyGroup') },
          ]}
        />
      </RadioField>
      <NumberField
        label={t('settings.apiBudgetPerHourRatePoints')}
        value={budget}
        onChange={setBudget}
        min={500}
        max={65000}
        hint={t('settings.accessradarPausesAndResumesTheNext')}
      />
      <ToggleField
        label={t('settings.useMyAccountWhenTheApp')}
        isChecked={fallback}
        onChange={setFallback}
        helper={
          v.fallbackEnabled && !v.fallbackIsMe
            ? t('settings.fallbackHelperAnotherAdmin')
            : t('settings.fallbackHelper')
        }
      />
    </EditForm>
  );
}

function RiskForm({ s, save, cancel }: { s: Settings; save: Saver; cancel: () => void }) {
  const [large, setLarge] = useState(s.largeGroupThreshold);
  const [wide, setWide] = useState(s.wideAdminProjects);
  const [apps, setApps] = useState(s.showAppAccounts);
  return (
    <EditForm
      dirty={
        large !== s.largeGroupThreshold ||
        wide !== s.wideAdminProjects ||
        apps !== s.showAppAccounts
      }
      onCancel={cancel}
      onSave={() =>
        save({ largeGroupThreshold: large, wideAdminProjects: wide, showAppAccounts: apps })
      }
    >
      <NumberField
        label={t('settings.largeGroupMembers')}
        value={large}
        onChange={setLarge}
        min={2}
        max={100000}
        hint={t('settings.groupsThisSizeOrBiggerThat')}
      />
      <NumberField
        label={t('settings.adminOfManySpaces')}
        value={wide}
        onChange={setWide}
        min={1}
        max={10000}
        hint={t('settings.peopleWhoAdministerAtLeastThis')}
      />
      <ToggleField
        label={t('settings.includeAppAccountsInRiskIndicators')}
        isChecked={apps}
        onChange={setApps}
      />
    </EditForm>
  );
}

function ReviewsForm({ s, save, cancel }: { s: Settings; save: Saver; cancel: () => void }) {
  const [requireKeepNote, setRequireKeepNote] = useState(s.requireKeepNote);
  return (
    <EditForm
      dirty={requireKeepNote !== s.requireKeepNote}
      onCancel={cancel}
      onSave={() => save({ requireKeepNote })}
    >
      <ToggleField
        label={t('settings.requireJustificationWhenKeepingAccess')}
        isChecked={requireKeepNote}
        onChange={setRequireKeepNote}
        helper={t('settings.revokeAndExceptionAlreadyRequireA')}
      />
    </EditForm>
  );
}

const ALERT_RULE_LABELS: Array<{
  key: keyof NonNullable<Settings['alerts']>;
  label: string;
  toggle: string;
}> = [
  {
    key: 'new-admin',
    get label() {
      return t('settings.newJiraAdmin');
    },
    get toggle() {
      return t('settings.alertOnNewJiraAdmin');
    },
  },
  {
    key: 'new-anonymous-grant',
    get label() {
      return t('settings.newAnonymousAnyoneGrant');
    },
    get toggle() {
      return t('settings.alertOnNewAnonymousGrant');
    },
  },
  {
    key: 'inactive-with-access',
    get label() {
      return t('settings.inactiveAccountWithAccess');
    },
    get toggle() {
      return t('settings.alertOnInactiveAccountWithAccess');
    },
  },
  {
    key: 'new-project-admin',
    get label() {
      return t('settings.newSpaceAdmin');
    },
    get toggle() {
      return t('settings.alertOnNewSpaceAdmin');
    },
  },
  {
    key: 'new-app-account-admin',
    get label() {
      return t('settings.newAppAccountAdmin');
    },
    get toggle() {
      return t('settings.alertOnNewAppAccountAdmin');
    },
  },
];

function AlertsForm({ s, save, cancel }: { s: Settings; save: Saver; cancel: () => void }) {
  const base = s.alerts ?? {
    'new-admin': true,
    'new-anonymous-grant': true,
    'inactive-with-access': true,
    'new-project-admin': true,
    'new-app-account-admin': true,
  };
  const [alerts, setAlerts] = useState(base);
  return (
    <EditForm
      dirty={JSON.stringify(alerts) !== JSON.stringify(base)}
      onCancel={cancel}
      onSave={() => save({ alerts })}
    >
      <Text as="p" color="color.text.subtle">
        {t('settings.alertsAreEvaluatedWhenASnapshot')}
      </Text>
      {ALERT_RULE_LABELS.map((r) => (
        <ToggleField
          key={r.key}
          label={r.toggle}
          isChecked={alerts[r.key]}
          onChange={(value) => setAlerts((a) => ({ ...a, [r.key]: value }))}
        />
      ))}
    </EditForm>
  );
}

/** Section titles and terms of the Settings page, shared by the page and its skeleton. */
function settingsSections(): Array<[string, string, string[]]> {
  return [
    [
      t('settings.snapshotSchedule'),
      t('settings.howOftenAccessradarRecordsTheAccess'),
      [t('settings.schedule')],
    ],
    [t('settings.keyPermissions'), t('settings.permissionsHighlightedInReviewsChangeReports'), []],
    [
      t('settings.retention'),
      t('settings.howLongSnapshotsAreKept'),
      [t('nav.snapshots.label'), t('settings.signedReviews')],
    ],
    [
      t('settings.collection'),
      t('settings.whatTheCollectorReadsAndHow'),
      [t('settings.groupMembers'), t('settings.apiBudget'), t('settings.adminFallback')],
    ],
    [
      t('overview.riskIndicators'),
      t('settings.thresholdsForTheOverviewSignals'),
      [t('settings.largeGroup'), t('settings.adminOfManySpaces'), t('settings.appAccounts')],
    ],
    [
      t('settings.reviews'),
      t('settings.justificationRulesForAccessDecisions'),
      [t('settings.keepJustification'), t('settings.revokeException')],
    ],
  ];
}

/** Terms of the "Security & data" section, shared by the page and its skeleton. */
function securityTerms(): string[] {
  return [
    t('settings.jiraAccess'),
    t('settings.workItemContent'),
    t('settings.whereDataLives'),
    t('settings.whoCanUseIt'),
    t('settings.exports'),
    t('settings.personalData'),
    t('settings.closedAccounts'),
    t('settings.auditLog'),
  ];
}

export function SettingsView() {
  const { status } = useApp();
  const meta = navItem('settings');
  const r = useCall<SettingsDto>('getSettings');
  const [drawer, setDrawer] = useState<DrawerLevel[]>([]);
  const [editionRefresh, setEditionRefresh] = useState<'idle' | 'pending' | 'failed' | 'retry'>(
    'idle',
  );
  const retryEdition = useRef<HTMLButtonElement>(null);
  const restoreEdition = useRef(false);
  useEffect(() => {
    if (!restoreEdition.current || editionRefresh === 'pending' || editionRefresh === 'retry')
      return;
    restoreEdition.current = false;
    if (document.hasFocus() && document.activeElement === document.body) {
      const target =
        editionRefresh === 'failed'
          ? retryEdition.current
          : document.getElementById('edition-override');
      target?.focus();
    }
  }, [editionRefresh]);
  const refreshEdition = async (retry = false) => {
    setEditionRefresh(retry ? 'retry' : 'pending');
    const results = await Promise.all([r.reload(), status.reload()]);
    const ok = results.every(Boolean);
    restoreEdition.current = retry
      ? document.activeElement === retryEdition.current
      : !ok && document.activeElement?.id === 'edition-override';
    setEditionRefresh(ok ? 'idle' : 'failed');
    return ok;
  };
  const section = useRef('');
  const [saved, setSaved] = useState('');
  const [confirmed, setConfirmed] = useState<{ before: SettingsDto; next: SettingsDto }>();
  // Keep the acknowledged settings visible even if the follow-up read fails.
  const v = confirmed && confirmed.before === r.data ? confirmed.next : r.data;
  const close = () => setDrawer([]);
  const save: Saver = async (patch, fallback) => {
    const next = await call<SettingsDto>('saveSettings', {
      settings: { ...v!.settings, ...patch },
      ...(fallback ? { fallback } : {}),
    });
    if (!next?.settings || !next.edition) throw new Error(t('api.unexpectedResponse'));
    setConfirmed({ before: r.data!, next });
    setSaved(section.current);
    close();
    void r.reload();
    void status.reload();
  };
  const edit = (title: string, description: string, content: ReactNode) => {
    section.current = title;
    setSaved('');
    setDrawer([{ key: title, title, description, content }]);
  };
  if (editionRefresh === 'failed' || editionRefresh === 'retry') {
    return (
      <PageFrame header={<PageHeader title={meta.title} description={meta.description} />}>
        <ErrorState
          title={t('settings.editionRefreshFailed')}
          message={t('settings.editionRetryHint')}
          retryRef={retryEdition}
          retrying={editionRefresh === 'retry'}
          retry={() => {
            if (editionRefresh === 'failed') void refreshEdition(true);
          }}
        />
      </PageFrame>
    );
  }
  const s = v?.settings;

  return (
    <PageFrame
      header={<PageHeader title={meta.title} description={meta.description} />}
      notice={
        editionRefresh === 'pending'
          ? undefined
          : staleNotice(r, t('settings.settingsCouldNotRefresh'))
      }
    >
      <Stack space="space.300">
        {r.error && !v ? (
          <ErrorState
            title={t('settings.settingsUnavailable')}
            message={r.error}
            retry={r.reload}
          />
        ) : !v || !s ? (
          <SkeletonRoot>
            {/* Compact edition row (R-9.7): mirrors the loaded page. */}
            <DetailsPhantom terms={[t('settings.edition')]} />
            {settingsSections().map(([title, description, terms]) => (
              <Section
                key={title}
                title={title}
                description={description}
                action={<Phantom width={48} height={32} />}
              >
                {terms.length ? (
                  <DetailsPhantom terms={terms} />
                ) : (
                  <Inline space="space.050" shouldWrap>
                    {[96, 120, 88, 140].map((w) => (
                      <Phantom key={w} width={w} height={16} />
                    ))}
                  </Inline>
                )}
              </Section>
            ))}
            {/* Same conditional sections as the loaded page (R-10.1). */}
            {status.data?.edition?.features?.changeAlerts ? (
              <Section
                title={t('settings.changeAlerts')}
                description={t('settings.inAppAlertsWhenAccessChanges')}
                action={<Phantom width={48} height={32} />}
              >
                <LinesPhantom lines={3} />
              </Section>
            ) : null}
            <Section
              title={t('settings.securityData')}
              description={t('settings.accessradarRunsOnAtlassianAndOnly')}
            >
              <DetailsPhantom terms={securityTerms()} />
            </Section>
          </SkeletonRoot>
        ) : (
          <>
            {!s.saved ? (
              <SectionMessage appearance="information" iconLabel={t('message.information')}>
                <Text as="p">{t('settings.youHaveNotChangedAnySettings')}</Text>
              </SectionMessage>
            ) : null}
            <EditionSection edition={v.edition} onChanged={() => refreshEdition()} />
            {editionRefresh === 'pending' ? (
              <SkeletonRoot>
                <LinesPhantom lines={3} />
              </SkeletonRoot>
            ) : (
              <>
                <Section
                  title={t('settings.snapshotSchedule')}
                  description={t('settings.howOftenAccessradarRecordsTheAccess')}
                  action={
                    <EditAction
                      title={t('settings.snapshotSchedule')}
                      description={t('settings.scheduledSnapshotsRunInTheBackground')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <ScheduleForm
                        s={s}
                        save={save}
                        cancel={close}
                        advanced={v.edition.features.customSchedules}
                      />
                    </EditAction>
                  }
                >
                  <Details rows={[[t('settings.schedule'), scheduleText(s)]]} />
                </Section>
                <Section
                  title={t('settings.keyPermissions')}
                  description={t('settings.permissionsHighlightedInReviewsChangeReports')}
                  action={
                    <EditAction
                      title={t('settings.keyPermissions')}
                      description={t('settings.whatReviewersSeeAndSignOff')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <KeyPermissionsForm s={s} save={save} cancel={close} />
                    </EditAction>
                  }
                >
                  <Inline as="span" space="space.050" shouldWrap>
                    {s.keyPermissions.map((k) => (
                      <Box as="span" key={k} xcss={permissionStyles.item}>
                        <Text size="small" weight="medium">
                          {permissionLabel(k)}
                        </Text>
                      </Box>
                    ))}
                  </Inline>
                </Section>
                <Section
                  title={t('settings.retention')}
                  description={t('settings.howLongSnapshotsAreKept')}
                  action={
                    <EditAction
                      title={t('settings.retention')}
                      description={t('settings.olderSnapshotsAreDeletedAutomatically')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <RetentionForm
                        s={s}
                        save={save}
                        cancel={close}
                        advanced={v.edition.features.unlimitedHistory}
                      />
                    </EditAction>
                  }
                >
                  <Details
                    rows={[
                      [
                        t('nav.snapshots.label'),
                        t('settings.retentionDaysValue', { count: s.retentionDays }),
                      ],
                      [t('settings.signedReviews'), t('settings.keptUntilDeletedWithTheApp')],
                    ]}
                  />
                </Section>
                <Section
                  title={t('settings.collection')}
                  description={t('settings.whatTheCollectorReadsAndHow')}
                  action={
                    <EditAction
                      title={t('settings.collection')}
                      description={t('settings.readOnlyNothingInJiraChanges')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <CollectionForm v={v} save={save} cancel={close} />
                    </EditAction>
                  }
                >
                  <Details
                    rows={[
                      [
                        t('settings.groupMembers'),
                        s.groupMembers === 'all'
                          ? t('settings.everyGroup')
                          : t('settings.groupsThatGrantAccess'),
                      ],
                      [
                        t('settings.apiBudget'),
                        t('settings.apiBudgetValue', {
                          budget: s.hourlyPointBudget.toLocaleString(getFormatLocale()),
                          used: v.usage.points.toLocaleString(getFormatLocale()),
                        }),
                      ],
                      [
                        t('settings.adminFallback'),
                        v.fallbackEnabled
                          ? v.fallbackIsMe
                            ? t('settings.fallbackOnYourAccount')
                            : t('settings.fallbackOnAnotherAdmin')
                          : t('settings.off'),
                      ],
                    ]}
                  />
                </Section>
                <Section
                  title={t('overview.riskIndicators')}
                  description={t('settings.thresholdsForTheOverviewSignals')}
                  action={
                    <EditAction
                      title={t('overview.riskIndicators')}
                      description={t('settings.tuneWhatCountsAsASignal')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <RiskForm s={s} save={save} cancel={close} />
                    </EditAction>
                  }
                >
                  <Details
                    rows={[
                      [
                        t('settings.largeGroup'),
                        t('settings.membersThreshold', { count: s.largeGroupThreshold }),
                      ],
                      [
                        t('settings.adminOfManySpaces'),
                        t('settings.spacesThreshold', { count: s.wideAdminProjects }),
                      ],
                      [
                        t('settings.appAccounts'),
                        s.showAppAccounts ? t('settings.included') : t('settings.excluded'),
                      ],
                    ]}
                  />
                </Section>
                <Section
                  title={t('settings.reviews')}
                  description={t('settings.justificationRulesForAccessDecisions')}
                  action={
                    <EditAction
                      title={t('settings.reviews')}
                      description={t('settings.whenReviewersMustExplainADecision')}
                      saved={saved}
                      onEdit={edit}
                    >
                      <ReviewsForm s={s} save={save} cancel={close} />
                    </EditAction>
                  }
                >
                  <Details
                    rows={[
                      [
                        t('settings.keepJustification'),
                        s.requireKeepNote
                          ? t('settings.requiredMin10Characters')
                          : t('settings.optional'),
                      ],
                      [t('settings.revokeException'), t('settings.alwaysRequiredMin10Characters')],
                    ]}
                  />
                </Section>
                {v.edition.features.changeAlerts ? (
                  <Section
                    title={t('settings.changeAlerts')}
                    description={t('settings.inAppAlertsWhenAccessChanges')}
                    action={
                      <EditAction
                        title={t('settings.changeAlerts')}
                        description={t('settings.whichRulesRaiseAnInAppAlert')}
                        saved={saved}
                        onEdit={edit}
                      >
                        <AlertsForm s={s} save={save} cancel={close} />
                      </EditAction>
                    }
                  >
                    <Details
                      rows={ALERT_RULE_LABELS.map((r) => [
                        r.label,
                        (s.alerts ?? {})[r.key] === false ? t('settings.off') : t('settings.on'),
                      ])}
                    />
                  </Section>
                ) : null}
                <Section
                  title={t('settings.securityData')}
                  description={t('settings.accessradarRunsOnAtlassianAndOnly')}
                >
                  <Details
                    rows={[
                      [t('settings.jiraAccess'), t('settings.jiraAccessValue')],
                      [t('settings.workItemContent'), t('settings.neverRead')],
                      [t('settings.whereDataLives'), t('settings.whereDataLivesValue')],
                      [t('settings.whoCanUseIt'), t('settings.whoCanUseItValue')],
                      [t('settings.exports'), t('settings.exportsValue')],
                      [
                        t('settings.personalData'),
                        v.privacy
                          ? t('settings.personalDataLastRun', {
                              at: formatLocal(v.privacy.at),
                              reported: v.privacy.reported,
                              stored: v.privacy.stored ?? v.privacy.reported,
                              closed: v.privacy.closedTotal ?? v.privacy.closed,
                            })
                          : t('settings.personalDataNotRun'),
                      ],
                      [t('settings.closedAccounts'), t('settings.closedAccountsValue')],
                      [
                        t('settings.auditLog'),
                        t('settings.auditLogValue', { count: s.retentionDays }),
                      ],
                    ]}
                  />
                </Section>
                {status.data?.spike ? (
                  <Section>
                    <SpikePanel />
                  </Section>
                ) : null}
              </>
            )}
          </>
        )}
      </Stack>
      <LevelSidePanel
        levels={drawer}
        onBack={() => setDrawer((l) => l.slice(0, -1))}
        onClose={close}
      />
    </PageFrame>
  );
}

const SOURCE_TEXT: Record<EditionView['source'], string> = {
  get env() {
    return t('settings.sourceEnv');
  },
  get stored() {
    return t('settings.sourceStored');
  },
  get license() {
    return t('settings.sourceLicense');
  },
  get development() {
    return t('settings.sourceDevelopment');
  },
};

/** Control inside a Details row (R-9.6): at most 280px wide. */
const permissionStyles = cssMap({
  item: {
    maxWidth: '100%',
    overflowWrap: 'anywhere',
    backgroundColor: token('color.background.neutral'),
    borderRadius: token('radius.small'),
    paddingInline: token('space.075'),
    paddingBlock: token('space.025'),
  },
});
const detailsControlStyles = cssMap({ root: { maxWidth: '17.5rem' } });

function EditionSection({
  edition,
  onChanged,
}: {
  edition: EditionView;
  onChanged: () => Promise<boolean>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const options: Opt<string>[] = [
    { label: t('settings.useTheLicense'), value: '' },
    { label: t('settings.standard'), value: 'standard' },
    { label: t('settings.advanced'), value: 'advanced' },
  ];
  const change = async (value: string) => {
    setBusy(true);
    try {
      await call<EditionView>('setEditionOverride', { edition: value || null });
      if (await onChanged()) toast.success(t('settings.editionOverrideSaved'));
    } catch (e) {
      toast.error(t('settings.couldNotSaveTheOverride'), errorText(e));
    } finally {
      setBusy(false);
    }
  };
  // R-9.7 (v2.0): one compact row with the current edition, its source and, on development and
  // staging only (canOverride), the edition override. No edition feature matrix.
  return (
    <Details
      rows={[
        [
          t('settings.edition'),
          <Inline space="space.150" alignBlock="center" shouldWrap key="e">
            <Inline as="span" space="space.050" alignBlock="center" shouldWrap>
              <Pill tone={edition.edition === 'advanced' ? 'discovery' : 'neutral'}>
                {edition.edition === 'advanced' ? t('settings.advanced') : t('settings.standard')}
              </Pill>
              <Text color="color.text.subtle">{SOURCE_TEXT[edition.source]}</Text>
            </Inline>
            {edition.canOverride === true ? (
              // Stored in KVS by setEditionOverride.
              <Box xcss={detailsControlStyles.root}>
                <SectionChoice
                  id="edition-override"
                  label={t('settings.editionOverride')}
                  disabled={edition.envOverride}
                  loading={busy}
                  options={options}
                  value={edition.override ?? ''}
                  onChange={(next) => void change(next)}
                />
              </Box>
            ) : null}
          </Inline>,
        ],
      ]}
    />
  );
}

function EditAction({
  title,
  description,
  saved,
  onEdit,
  children,
}: {
  title: string;
  description: string;
  saved: string;
  onEdit: (title: string, description: string, content: ReactNode) => void;
  children: ReactNode;
}) {
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      {saved === title ? (
        <Box role="status">
          <Text color="color.text.success">{t('settings.settingsSaved')}</Text>
        </Box>
      ) : null}
      <Button
        aria-label={t('settings.edit') + ' · ' + title}
        onClick={() => onEdit(title, description, children)}
      >
        {t('settings.edit')}
      </Button>
    </Inline>
  );
}
