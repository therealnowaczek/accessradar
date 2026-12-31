import { cssMap } from '@atlaskit/css';
import { Box } from '@atlaskit/primitives/compiled/box';
import { Text } from '@atlaskit/primitives/compiled/text';
import { token } from '@atlaskit/tokens';

const styles = cssMap({
  list: { padding: token('space.0'), margin: token('space.0'), minWidth: '0' },
  row: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) fit-content(62%)',
    columnGap: token('space.150'),
    alignItems: 'baseline',
    paddingBlock: token('space.100'),
    borderBlockStartWidth: token('border.width'),
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: token('color.border'),
    overflowWrap: 'anywhere',
  },
  value: { margin: token('space.0'), textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
});

type Metric = readonly [label: string, value: string | number];

export function OnboardingMetrics({ rows }: { rows: readonly Metric[] }) {
  return (
    <Box as="dl" xcss={styles.list}>
      {rows.map(([label, value]) => (
        <Box key={label} xcss={styles.row}>
          <Box as="dt">
            <Text color="color.text.subtle">{label}</Text>
          </Box>
          <Box as="dd" xcss={styles.value}>
            <Text weight="medium">{value}</Text>
          </Box>
        </Box>
      ))}
    </Box>
  );
}
