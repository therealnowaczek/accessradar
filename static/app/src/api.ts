import { invoke } from '@forge/bridge';
import { t } from './i18n';
import { translatedError } from './i18n/server';

export type Result<T> = { ok: true; data: T } | { ok: false; error: string; forbidden?: boolean };

export class AccessDenied extends Error {}

const timedReads = new Set([
  'getStatus',
  'getOverview',
  'getSample',
  'listSnapshots',
  'getSnapshot',
  'listProjects',
  'exploreProjects',
  'projectAccess',
  'exploreGroups',
  'groupDetail',
  'exploreSeats',
  'explorePeople',
  'personAccess',
  'globalPermissions',
  'getChanges',
  'accessMatrix',
  'listReviews',
  'getReview',
  'getVerifyJob',
  'listExceptions',
  'listAlerts',
  'getWeeklyDigest',
  'listCampaigns',
  'previewCampaign',
  'getCampaignRun',
  'listRemediation',
  'getEvidencePack',
  'getSettings',
  'getEdition',
  'getActivity',
  'getExposure',
  'getAuditChanges',
  'getPolicies',
  'getPolicyEvidence',
  'getMyAssignment',
]);

async function request(key: string, payload: Record<string, unknown>) {
  const pending = invoke(key, payload);
  if (!timedReads.has(key)) return pending;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(t('api.somethingWentWrong'))), 20_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

/** Resolvers answer { ok, data } | { ok: false, error } (MarginRadar convention); unwrap or throw. */
export async function call<T>(key: string, payload: Record<string, unknown> = {}): Promise<T> {
  const r = (await request(key, payload)) as Result<T> | undefined;
  if (!r || typeof r !== 'object' || !('ok' in r)) throw new Error(t('api.unexpectedResponse'));
  if (!r.ok) {
    if (r.forbidden) throw new AccessDenied(t('api.noAccess'));
    throw new Error(r.error);
  }
  return r.data;
}

const rawErrorText = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : t('api.somethingWentWrong');

/** User-facing error text; the generic Forge payload message is never shown as-is (R-9.5). */
export const errorText = (e: unknown) => {
  const text = rawErrorText(e);
  if (e instanceof AccessDenied) return t('api.noAccess');
  if (/request payload is not valid/i.test(text)) return t('api.invalidValues');
  if (text === t('shared.incompleteReport') || text === 'No snapshot to export')
    return t('shared.incompleteReport');
  if (text === t('api.unexpectedResponse') || text === t('reviewsView.emptyEvidencePack'))
    return text;
  return translatedError(text) ?? t('api.somethingWentWrong');
};

// ---------- shared types (mirror src/api) ----------
export type SnapshotStatus = 'queued' | 'running' | 'complete' | 'partial' | 'failed';

export type Snapshot = {
  seq: number;
  status: SnapshotStatus;
  trigger: string;
  collectorMode: string;
  engineVersion: string;
  startedAt: number;
  finishedAt: number | null;
  updatedAt: number;
  progress: {
    step: string;
    batch: number;
    batches?: number;
    message?: string;
    counts?: Record<string, number>;
  } | null;
  stats: Record<string, number> | null;
  points: number;
  calls: number;
  contentHash: string | null;
  error: string | null;
  gaps: number;
};

export type Coverage = { area: string; target: string; status: string; reason: string };

export type Status = {
  engineVersion: string;
  spike: boolean;
  settingsSaved: boolean;
  frequency: string;
  latest: Snapshot | null;
  active: Snapshot | null;
  lastAttempt: Snapshot | null;
  /** Undismissed admin notices (reminders + alerts). */
  noticeCount?: number;
  /** Undismissed change alerts (Advanced). */
  alertCount?: number;
  edition?: EditionView;
};

export type ProjectRef = {
  id: string;
  key: string;
  name: string;
  style: 'company' | 'team';
  schemeId: string | null;
  schemeName: string | null;
};

export type SubjectView = {
  key: string;
  type: 'user' | 'group' | 'conditional' | 'anonymous';
  id: string;
  name: string;
  accountType?: string;
  active?: boolean;
};

export type Reason = { text: string; code: string; via: { kind: string; label: string } };

export type Risk = {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  learnMore?: string;
  count: number;
  items: Array<{ id: string; label: string; detail?: string }>;
  partial?: boolean;
};

export type Overview = {
  snapshot: Snapshot | null;
  coverage?: Coverage[];
  active: Snapshot | null;
  metrics?: {
    projects: number;
    teamManaged: number;
    schemes: number;
    grants: number;
    groups: number;
    groupsRead: number;
    people: number;
    inactivePeople: number;
    appAccounts: number;
    accessEntries: number;
  };
  risks?: Risk[];
  changes?: { granted: number; revoked: number; fromSeq: number } | null;
  reviews: {
    open: number;
    signed: number;
    lastSigned: { id: string; name: string; signedAt: number } | null;
    overdue: Array<{ id: string; name: string; dueAt: number }>;
  };
  reviewPrompt?: { show: boolean; url: string };
  remediation?: { open: number; stillPresent: number; verified: number };
  usage: { points: number; calls: number };
  budget: number;
};

export type WithSnapshot<T> = { snapshot: Snapshot | null; data: T | null };

export type ProjectRow = ProjectRef & {
  lead: string | null;
  people: number;
  appAccounts: number;
  browse: number;
  /** People (not app accounts) with Administer projects. */
  admins: number;
  /** App accounts with Administer projects (older servers omit it). */
  appAdmins?: number;
  anonymous: boolean;
  unexpanded: number;
  conditional: number;
};

export type ProjectAccess = {
  project: ProjectRef;
  rows: Array<{ subject: SubjectView; perms: Record<string, Reason[]>; partial: boolean }>;
  permissions: string[];
};

export type GroupRow = {
  id: string;
  name: string;
  membersStatus: string;
  members: number | null;
  inactiveMembers: number | null;
  access: string[];
  applications: string[];
  projects: number;
  grants: number;
  tracked?: boolean;
};

export type GroupDetail = {
  id: string;
  name: string;
  membersStatus: string;
  members: SubjectView[];
  access: string[];
  applications: string[];
  schemeGrants: Array<{ scheme: string; permission: string }>;
  roles: Array<{ projectId: string; roleId: string; roleName: string; project: ProjectRef }>;
  usage: Array<{
    project: ProjectRef;
    permissions: Array<{ permission: string; reasons: string[] }>;
  }>;
};

export type PersonRow = {
  accountId: string;
  name: string;
  accountType: string;
  active: boolean;
  projects: number;
  adminProjects: number;
  groups: number;
  jiraAdmin: boolean;
};

export type PersonAccess = {
  person: SubjectView;
  groups: Array<{ id: string; name: string; access: string[] }>;
  adminVia: string[];
  projects: Array<{ project: ProjectRef; perms: Record<string, Reason[]> }>;
  changes: {
    fromSeq: number;
    granted: Array<{ project: ProjectRef; permission: string; reasons: string[] }>;
    revoked: Array<{ project: ProjectRef; permission: string; reasons: string[] }>;
  } | null;
  keyPermissions: string[];
};

export type AccessChange = {
  subject: SubjectView;
  project: ProjectRef;
  permission: string;
  reasons: string[];
  codes: string[];
};

export type FactChange = {
  category: 'projects' | 'groups' | 'schemes' | 'people';
  change: 'added' | 'removed' | 'changed';
  kind: string;
  label: string;
  detail: string;
  projectIds: string[];
  groupId: string | null;
  permission: string | null;
};

export type Changes = {
  a: Snapshot | null;
  b: Snapshot | null;
  keyPermissions: string[];
  granted: AccessChange[];
  revoked: AccessChange[];
  facts: FactChange[];
};

export type ReviewScope = { type: 'site' | 'projects' | 'groups'; ids: string[] };

export type ReviewSummary = {
  id: string;
  name: string;
  scope: ReviewScope;
  keyPermissions: string[];
  baseSeq: number;
  compareSeq: number | null;
  status: 'draft' | 'in_progress' | 'signed';
  createdBy: string;
  createdAt: number;
  dueAt: number | null;
  itemCount: number;
  signedBy: string | null;
  signedAt: number | null;
  signerTz: string | null;
  attestation: string | null;
  evidenceHash: string | null;
  engineVersion: string;
  signatureVersion?: number;
  coverageHash?: string | null;
  chainSeq?: number | null;
  prevReviewHash?: string | null;
  decided?: number;
  flagged?: number;
};

export type ReviewItem = {
  idx: number;
  itemKey: string;
  subjectType: SubjectView['type'];
  subjectId: string;
  projectId: string | null;
  groupId: string | null;
  permissions: string[];
  reasons: string[];
  pathCodes: string[];
  change: 'new' | 'unchanged' | 'removed' | null;
  risk: number;
  decision: 'keep' | 'revoke' | 'exception' | null;
  note: string | null;
  expiresAt?: number | null;
  decidedBy: string | null;
  decidedAt: number | null;
  subject: SubjectView;
  project: ProjectRef | null;
  groupName: string | null;
  decidedByName: string | null;
  /** C5: set when access changed after the decision; the decision must be made again. */
  recheck?: { currentPermissions: string[] } | null;
};

export type Limitations = {
  version: number;
  statements: string[];
  completeness: 'complete' | 'partial' | 'failed';
  gapCount: number;
  label: string;
};

export type ReviewDetail = {
  requireKeepNote?: boolean;
  review: ReviewSummary & {
    createdByName: string | null;
    signedByName: string | null;
    scopeLabels: string[];
  };
  base: Snapshot | null;
  compare: Snapshot | null;
  coverage: Coverage[];
  limitations?: Limitations;
  completeness?: Limitations['completeness'];
  items: ReviewItem[];
  recheckCount?: number;
};

export type Settings = {
  frequency: 'off' | 'daily' | 'weekly';
  hourUtc: number;
  weekday: number;
  retentionDays: number;
  keyPermissions: string[];
  groupMembers: 'referenced' | 'all';
  largeGroupThreshold: number;
  wideAdminProjects: number;
  hourlyPointBudget: number;
  showAppAccounts: boolean;
  requireKeepNote: boolean;
  alerts?: {
    'new-admin': boolean;
    'new-anonymous-grant': boolean;
    'inactive-with-access': boolean;
    'new-project-admin': boolean;
    'new-app-account-admin': boolean;
  };
  saved?: boolean;
};

export type Edition = 'standard' | 'advanced';

export type EditionFeatures = {
  customSchedules: boolean;
  unlimitedHistory: boolean;
  remediationVerification: boolean;
  delegatedReviews: boolean;
  reviewCampaigns: boolean;
  changeAlerts: boolean;
  evidencePack: boolean;
  rovo: boolean;
  signatureChain: boolean;
  policyRules: boolean;
  jiraWorkItems: boolean;
};

/** Resolved on the server (env > saved override > license); the UI only shows or hides promos. */
export type EditionView = {
  edition: Edition;
  source: 'env' | 'stored' | 'license' | 'development';
  override: Edition | null;
  features: EditionFeatures;
  envOverride: boolean;
  /** False on Marketplace production — override control is hidden. */
  canOverride?: boolean;
  comingSoon?: Array<keyof EditionFeatures>;
};

export type SettingsView = {
  settings: Settings;
  edition: EditionView;
  /** Standard edition and ≤10 active humans in the latest snapshot. */
  fallbackIsMe: boolean;
  fallbackEnabled: boolean;
  privacy: {
    at: number;
    stored?: number;
    reported: number;
    closed: number;
    updated: number;
    closedTotal?: number;
  } | null;
  usage: { points: number; calls: number };
};

export type ActivityEvent = {
  id: number;
  at: number;
  actor: string;
  actorName: string;
  action: string;
  target: string | null;
  /** Name of the review or campaign the event refers to, when known. */
  targetLabel?: string | null;
  detail: Record<string, unknown> | null;
};

export type Probe = { name: string; status: number; count?: number; error?: string };
export type SpikeResult = { asUser: Probe[]; asApp: Probe[]; impersonationQueued: boolean };

// Legacy live project list (asUser), used before the first snapshot.
export type LiveProject = {
  id: string;
  key: string;
  name: string;
  typeKey: string;
  managed: 'company' | 'team';
  category?: string;
};
export type ProjectList = { projects: LiveProject[]; complete: boolean };

/** Weekly in-app access digest (Standard and Advanced); mirrors src/engine/digest.ts. */
export type DigestRule =
  | 'new-admin'
  | 'new-anonymous-grant'
  | 'inactive-with-access'
  | 'new-project-admin'
  | 'new-app-account-admin';

export interface WeeklyDigest {
  version: 1;
  status: 'ready' | 'no-snapshot' | 'no-baseline';
  generatedAt: number;
  periodStart: number;
  periodEnd: number;
  base: { seq: number; startedAt: number } | null;
  head: { seq: number; startedAt: number } | null;
  partialWeek: boolean;
  total: number;
  counts: Record<DigestRule, number>;
  items: Array<{ rule: DigestRule; severity: 'high' | 'medium'; title: string; body: string }>;
  omitted: number;
  trackedGroups?: TrackedGroupsSummary;
}

export interface TrackedGroupChange {
  groupId: string;
  name: string;
  status: 'changed' | 'unchanged' | 'gone';
  spacesAdded: Array<{ key: string; name: string; permissions: string[] }>;
  spacesRemoved: Array<{ key: string; name: string; permissions: string[] }>;
  permissionsChanged: Array<{ key: string; name: string; added: string[]; removed: string[] }>;
  membersJoined: number | null;
  membersLeft: number | null;
}

export interface TrackedGroupsSummary {
  tracked: number;
  changed: number;
  changes: TrackedGroupChange[];
}

export type SeatFlag = 'no-space-access' | 'multiple-products';
export interface SeatReport {
  products: Array<{
    key: string;
    name: string;
    groups: Array<{
      id: string;
      name: string;
      membersStatus: string;
      members: number | null;
      deactivated: number;
    }>;
    seats: number;
    deactivated: number;
    emptyGroups: number;
    partial: boolean;
  }>;
  people: Array<{
    accountId: string;
    name: string;
    products: string[];
    spaces: number;
    flags: SeatFlag[];
  }>;
  totals: {
    seatHolders: number;
    noSpaceAccess: number;
    multipleProducts: number;
    deactivated: number;
  };
  accessPartial: boolean;
  noProducts: boolean;
}
