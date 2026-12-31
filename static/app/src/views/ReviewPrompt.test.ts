import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';

vi.mock('@forge/bridge', () => ({ router: { open: vi.fn() }, invoke: vi.fn() }));
vi.mock('../api', () => ({ call: vi.fn(), errorText: String }));
vi.mock('../Toast', () => ({ useToast: () => ({}) }));
vi.mock('@atlaskit/heading', () => ({ default: () => null }));
vi.mock('../ProgressButton', () => ({ ProgressButton: () => null }));
vi.mock('@atlaskit/button/link', () => ({ default: () => null }));
vi.mock('@atlaskit/primitives', () => ({
  Text: () => null,
  Inline: () => null,
  Stack: () => null,
}));

import { ReviewPromptMessage } from './ReviewPrompt';

const URL_ =
  'https://marketplace.atlassian.com/apps/3691498947/accessradar-access-review-permission-audit-for-jira?tab=reviews&hosting=cloud';

type Props = Record<string, any>;
const setup = (cancel = false) => {
  const answers: string[] = [];
  const opened: string[] = [];
  const root = ReviewPromptMessage({
    url: URL_,
    onAnswer: (a) => answers.push(a),
    open: async (u) => {
      opened.push(u);
      if (cancel) throw new Error('Cancelled');
    },
  }) as ReactElement<Props>;
  const actions = root.props.children[2].props.children as ReactElement<Props>[];
  return { root, actions, answers, opened };
};
const text = (n: ReactNode): string =>
  isValidElement<Props>(n)
    ? text(n.props.children)
    : Array.isArray(n)
      ? n.map(text).join('')
      : String(n ?? '');

describe('ReviewPromptMessage', () => {
  it('has the standard EN copy', () => {
    expect(en['reviewPrompt.title']).toBe('Share your experience with {appName}');
    expect(en['reviewPrompt.body']).toBe(
      'Your review on Atlassian Marketplace helps other teams decide if {appName} fits their needs.',
    );
    expect(en['reviewPrompt.open']).toBe('Write a review');
    expect(en['reviewPrompt.alreadyDone']).toBe('I already reviewed');
    expect(en['reviewPrompt.dismiss']).toBe('Hide for this site');
  });
  it('is a neutral h2 section with the app name in title and body, and no X', () => {
    const { root } = setup();
    expect(root.props.appearance).toBeUndefined();
    expect(root.props.children[0].props.as).toBe('h2');
    expect(root.props.isDismissible).toBeUndefined();
    expect(text(root.props.children[0])).toBe('Share your experience with AccessRadar');
    expect(text(root.props.children[1])).toBe(
      'Your review on Atlassian Marketplace helps other teams decide if AccessRadar fits their needs.',
    );
  });
  it('has exactly three labelled actions and no link in the body', () => {
    const { root, actions } = setup();
    expect(actions.map((a) => text(a.props.children))).toEqual([
      'Write a review',
      'I already reviewed',
      'Hide for this site',
    ]);
    const body = root.props.children[1] as ReactElement<Props>;
    expect(typeof body.props.children).toBe('string');
    expect(body.props.href).toBeUndefined();
  });
  it('keeps only the submitted button busy', () => {
    const root = ReviewPromptMessage({
      url: URL_,
      onAnswer: vi.fn(),
      saving: 'dismissed',
    }) as ReactElement<Props>;
    const actions = root.props.children[2].props.children as ReactElement<Props>[];
    expect(actions.map((action) => action.props['aria-disabled'])).toEqual([true, true, true]);
    expect(actions[1].props.busy).toBe(false);
    expect(actions[2].props.busy).toBe(true);
  });
  it('Write a review opens the exact URL, prevents default and stores done', async () => {
    const { actions, answers, opened } = setup();
    expect(actions[0].props.href).toBe(URL_);
    expect(URL_).not.toContain('utm_');
    const preventDefault = vi.fn();
    await actions[0].props.onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(opened).toEqual([URL_]);
    expect(answers).toEqual(['done']);
  });
  it('keeps the site decision unchanged on cancelled navigation', async () => {
    const { actions, answers } = setup(true);
    await actions[0].props.onClick({ preventDefault: vi.fn() });
    expect(answers).toEqual([]);
  });
  it('I already reviewed stores done, Hide for this site stores dismissed, neither opens the URL', () => {
    const { actions, answers, opened } = setup();
    actions[1].props.onClick({ currentTarget: {} });
    actions[2].props.onClick({ currentTarget: {} });
    expect(answers).toEqual(['done', 'dismissed']);
    expect(opened).toEqual([]);
  });
});
