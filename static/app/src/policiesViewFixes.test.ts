import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(new URL('./views/PoliciesView.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

describe('PoliciesView E2E fixes', () => {
  it('never reads e.currentTarget inside a functional state updater (blank-iframe crash)', () => {
    // setX((prev) => ... e.currentTarget ...) runs after React cleared currentTarget.
    const updaters = src.match(/set[A-Z]\w*\(\(\w+\) =>[\s\S]*?\)\)?\}/g) ?? [];
    for (const u of updaters) expect(u).not.toMatch(/currentTarget|\.target\b/);
    // The shared field reads the event synchronously. Its parent only receives the string.
    const input = readFileSync(new URL('./EditForm.tsx', import.meta.url), 'utf8');
    expect(input).toContain('onChange={(event) => onChange(event.currentTarget.value)}');
    expect(src).toContain('onChange={(projectKey) => setW({ ...w, projectKey })}');
    expect(src).toContain('onChange={(issueType) => setW({ ...w, issueType })}');
  });

  it('guards the Why drawer and Why cell against a missing why or paths', () => {
    expect(src).toContain('(v.why?.paths ?? []).map(');
    expect(src).toContain('{v.why?.paths?.[0]');
    expect(src).toContain('{v.why?.partial ? (');
  });

  it('gives the violations table fixed column widths and lets the Why link wrap', () => {
    for (const w of [20, 15, 30, 11, 12]) expect(src).toContain(`width: ${w}`);
    expect(src).toContain('className="policies-why"');
    expect(css).toMatch(/\.policies-why button[\s\S]*white-space: normal/);
  });

  it('hides the header Add policy CTA while the empty state shows it (R-3.2)', () => {
    expect(src).toContain('data.data.policies.length > 0 ? (');
  });

  it('shows a loading state on Evaluate now', () => {
    expect(src).toMatch(
      /<ProgressButton\s+busy=\{evaluating\}\s+isDisabled=\{evaluating\}\s+onClick=\{\(\) => void evaluate\(\)\}\s*>/,
    );
  });
});
