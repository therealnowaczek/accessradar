import { describe, expect, it } from 'vitest';
import { snapshotStatLabel } from './snapshotStats';

describe('snapshotStatLabel', () => {
  it('labels activeHumans instead of showing the raw key', () => {
    expect(snapshotStatLabel('activeHumans')).toBe(
      'Active people (excluding app accounts and inactive)',
    );
  });

  it('labels every stored snapshot stat key', () => {
    for (const key of [
      'project',
      'scheme',
      'grant',
      'role',
      'role_actor',
      'group',
      'group_access',
      'group_member',
      'app_role',
      'app_role_group',
      'person',
      'activeHumans',
    ]) {
      expect(snapshotStatLabel(key), key).not.toBe(key);
    }
  });

  it('labels the live progress counters', () => {
    expect(snapshotStatLabel('projects')).toBe('Spaces');
    expect(snapshotStatLabel('grants')).toBe('Permission grants');
    expect(snapshotStatLabel('groups')).toBe('Groups');
    expect(snapshotStatLabel('projectsDone')).toBe('Spaces read');
    expect(snapshotStatLabel('groupsDone')).toBe('Groups read');
    expect(snapshotStatLabel('groupTargets')).toBe('Groups to read');
    expect(snapshotStatLabel('users')).toBe('People and app accounts');
  });

  it('falls back to the key for unknown stats and ignores prototype names', () => {
    expect(snapshotStatLabel('mystery')).toBe('mystery');
    expect(snapshotStatLabel('toString')).toBe('toString');
  });
});
