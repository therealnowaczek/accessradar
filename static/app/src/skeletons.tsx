import { Box } from '@atlaskit/primitives/compiled/box';
import { cssMap } from '@atlaskit/css';
import type { ReactNode } from 'react';
import { Grid, Inline, Stack } from '@atlaskit/primitives';
import Skeleton from '@atlaskit/skeleton';
import { t } from './i18n';
import { token } from '@atlaskit/tokens';
import { NAV } from './routes';
import {
  Details,
  FilterBar,
  MetricGrid,
  MetricTile,
  PageFrame,
  PageHeader,
  SplitLayout,
} from './ui';

const boxSpacing = cssMap({
  compactPanel: { padding: token('space.150') },
});

/*
 * First-load skeletons (Radrly layout standard, chapter 10). A skeleton renders the real frame
 * (PageFrame, PageHeader with the real title, real section titles and table headers) and only
 * swaps the data for ADS Skeleton blocks, so nothing moves when the data arrives. Never a
 * full-page spinner.
 */

const RADIUS = { small: token('radius.small'), full: token('radius.full') } as const;

/** One placeholder block: ADS Skeleton (token colour and shimmer), hidden from screen readers. */
export function Phantom({
  width = '100%',
  height = 12,
  radius = 'small',
}: {
  width?: number | string;
  height?: number;
  radius?: keyof typeof RADIUS;
}) {
  return (
    <Box aria-hidden="true">
      <Skeleton width={width} height={height} borderRadius={RADIUS[radius]} isShimmering />
    </Box>
  );
}

/** Root of every skeleton: announced once as loading; the blocks inside are aria-hidden. */
export function SkeletonRoot({ children }: { children: ReactNode }) {
  return (
    <Box role="group" aria-busy="true" aria-label={t('skeletons.loading')}>
      <Stack space="space.300">{children}</Stack>
    </Box>
  );
}

/** Text lines of a paragraph or list. */
export function LinesPhantom({ lines = 3 }: { lines?: number }) {
  return (
    <Stack space="space.100">
      {Array.from({ length: lines }, (_, i) => (
        <Phantom key={i} width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </Stack>
  );
}

/** KPI tiles: the same ADS Box as Metric, with label, value and hint blocks. */
export function MetricGridPhantom({
  count = 4,
  hints = true,
}: {
  count?: number;
  hints?: boolean;
}) {
  return (
    <MetricGrid>
      {Array.from({ length: count }, (_, i) => (
        <MetricTile key={i}>
          <Stack space="space.100">
            <Phantom width="50%" />
            <Phantom width={48} height={24} />
            {hints ? <Phantom width="70%" height={10} /> : null}
          </Stack>
        </MetricTile>
      ))}
    </MetricGrid>
  );
}

const controlStyles = cssMap({ root: { width: '15rem', maxWidth: '100%' } });

/** Filter bar with placeholder controls (ADS Select / Textfield height). */
export function FilterBarPhantom({ controls = 2 }: { controls?: number }) {
  return (
    <FilterBar>
      {Array.from({ length: controls }, (_, i) => (
        <Box key={i} xcss={controlStyles.root}>
          <Stack space="space.050">
            <Phantom height={16} width={110} />
            <Phantom height={32} />
          </Stack>
        </Box>
      ))}
    </FilterBar>
  );
}

/** Definition list with the real terms and placeholder values. */
export function DetailsPhantom({ terms }: { terms: string[] }) {
  return <Details rows={terms.map((term, i) => [term, <Phantom key={i} width="60%" />])} />;
}

/** Heading-sized placeholder (dynamic section titles such as "Snapshot #12"). */
export function HeadingPhantom({ description = true }: { description?: boolean }) {
  return (
    <Stack space="space.100">
      <Phantom width={180} height={24} />
      {description ? <Phantom width={280} /> : null}
    </Stack>
  );
}

const growStyles = cssMap({ root: { flexGrow: 1 } });
const appHeaderStyles = cssMap({ root: { paddingBlock: token('space.300') } });

/** Avatar and name line (SubjectCell) while a person loads. */
export function SubjectPhantom() {
  return (
    <Inline space="space.150" alignBlock="center">
      <Phantom width={32} height={32} radius="full" />
      <Box xcss={growStyles.root}>
        <Phantom width="40%" />
      </Box>
    </Inline>
  );
}

/** Generic page content: a section header, KPI tiles and a table-shaped block. */
function ContentPhantom() {
  return (
    <SkeletonRoot>
      <HeadingPhantom />
      <MetricGridPhantom />
      <Grid gap="space.150">
        {Array.from({ length: 6 }, (_, i) => (
          <Phantom key={i} width={i % 2 ? '100%' : '92%'} height={16} />
        ))}
      </Grid>
    </SkeletonRoot>
  );
}

/**
 * Full-screen-shaped first load before the Forge context is known (which module rendered the
 * iframe): the page frame with a placeholder title. Replaces the old full-page spinner.
 */
export function AppPhantom() {
  return (
    <PageFrame
      header={
        <header className="page-header">
          <Box xcss={appHeaderStyles.root} aria-hidden="true">
            <Stack space="space.150">
              <Phantom width={220} height={28} />
              <Phantom width={360} />
            </Stack>
          </Box>
        </header>
      }
    >
      <ContentPhantom />
    </PageFrame>
  );
}

/** Admin page while its screen chunk loads: the real split layout, title and description. */
export function AdminPhantom({ title, description }: { title: string; description: string }) {
  return (
    <SplitLayout
      sidebar={
        <Box aria-hidden="true">
          <div className="admin-nav-compact">
            <Phantom width={32} height={32} />
            <Phantom width={124} height={36} />
          </div>
          <div className="admin-nav-full">
            <Box xcss={boxSpacing.compactPanel}>
              <Stack space="space.300">
                <Phantom width={144} height={36} />
                {NAV.map((group) => (
                  <Stack key={group.group} space="space.150">
                    <Phantom width="40%" />
                    {group.items.map((item) => (
                      <Phantom key={item.id} width="76%" height={20} />
                    ))}
                  </Stack>
                ))}
              </Stack>
            </Box>
          </div>
        </Box>
      }
    >
      <PageFrame header={<PageHeader title={title} description={description} />}>
        <ContentPhantom />
      </PageFrame>
    </SplitLayout>
  );
}

/** Page (Get started, space review) while its screen chunk loads. */
export function PagePhantom({ title, description }: { title: string; description?: string }) {
  return (
    <PageFrame header={<PageHeader title={title} description={description} />}>
      <ContentPhantom />
    </PageFrame>
  );
}
