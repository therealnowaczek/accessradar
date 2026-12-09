import { PERMISSION_LABELS } from '../format';
import type { MessageKey } from './index';

/** English Jira permission label ("Browse projects") to its UI key ("perm.BROWSE_PROJECTS"). */
export const PERMISSION_EN_TO_KEY: ReadonlyMap<string, MessageKey> = new Map(
  Object.entries(PERMISSION_LABELS).map(([key, label]) => [label, `perm.${key}` as MessageKey]),
);
