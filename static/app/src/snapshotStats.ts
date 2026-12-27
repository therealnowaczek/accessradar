import { t } from './i18n';

/**
 * Localized labels for snapshot stats (Contents of the snapshot detail drawer) and for the live
 * progress counts. Stored keys are fact kinds plus "activeHumans"; progress also uses camelCase
 * counters. Unknown keys fall back to the raw key.
 */
const STAT_LABEL: Record<string, () => string> = {
  project: () => t('snapshots.statProject'),
  scheme: () => t('snapshots.statScheme'),
  grant: () => t('snapshots.statGrant'),
  role: () => t('snapshots.statRole'),
  role_actor: () => t('snapshots.statRoleActor'),
  group: () => t('snapshots.statGroup'),
  group_access: () => t('snapshots.statGroupAccess'),
  group_member: () => t('snapshots.statGroupMember'),
  app_role: () => t('snapshots.statAppRole'),
  app_role_group: () => t('snapshots.statAppRoleGroup'),
  person: () => t('snapshots.statPerson'),
  activeHumans: () => t('snapshots.statActiveHumans'),
  // Live progress counters.
  projects: () => t('snapshots.statProject'),
  grants: () => t('snapshots.statGrant'),
  groups: () => t('snapshots.statGroup'),
  users: () => t('snapshots.statPerson'),
  projectsDone: () => t('snapshots.statProjectsDone'),
  groupsDone: () => t('snapshots.statGroupsDone'),
  groupTargets: () => t('snapshots.statGroupTargets'),
};

export function snapshotStatLabel(key: string): string {
  const label = Object.prototype.hasOwnProperty.call(STAT_LABEL, key) ? STAT_LABEL[key] : undefined;
  return label ? label() : key;
}
