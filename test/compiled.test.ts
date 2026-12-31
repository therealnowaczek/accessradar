import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';

it('compiles ADS styles before React and serves extracted CSS relative to Forge', () => {
  const config = readFileSync('vite.config.ts', 'utf8');
  const start = config.indexOf('compiled({');
  expect(start).toBeGreaterThan(-1);
  expect(config.indexOf('react(')).toBeGreaterThan(start);
  expect(config).toContain("'@atlaskit/css'");
  expect(config).toContain("'@atlaskit/tokens/babel-plugin'");
  expect(config).toContain('extract: true');
  expect(config).toContain('href="./assets/compiled-extracted-');
});
