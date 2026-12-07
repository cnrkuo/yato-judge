import { UserLevel } from '@yato/contract';
import { Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { api, load } from '~/lib/api.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { Badge, ButtonLink, Card, Cluster, css, Empty, Grid, PageHeader, Stack, Stats, Time } from '~/ui';
import type { Route } from './+types/user';

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await load(request, (o) => api.user.get({ username: params.username }, o));
  // The Markdown source stays on the server; the page only needs the HTML.
  const introduction = user.introduction ? await renderMarkdown(user.introduction) : null;
  return { ...user, introduction };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.username ?? 'User' }];

function role(level: UserLevel): string | null {
  if (level >= UserLevel.ROOT) return 'Site owner';
  if (level >= UserLevel.ADMIN) return 'Administrator';
  if (level <= UserLevel.BANNED) return 'Banned';
  return null;
}

function ProblemLinks({ ids, empty }: { ids: number[]; empty: string }) {
  if (ids.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Cluster gap="xs">
      {ids.map((id) => (
        <ButtonLink key={id} to={`/problems/${id}`} size="sm">
          {id}
        </ButtonLink>
      ))}
    </Cluster>
  );
}

export default function User({ loaderData: user }: Route.ComponentProps) {
  const { stats } = user;
  const badge = role(user.level);
  return (
    <Stack gap="lg">
      <Cluster gap="md">
        {user.avatarUrl && <img src={user.avatarUrl} alt="" className={css.avatar} />}
        <PageHeader
          tight
          title={user.username}
          meta={
            <Cluster>
              {badge && <Badge tone="primary">{badge}</Badge>}
              {user.nickname && <span>{user.nickname}</span>}
              <span>
                Joined <Time value={user.createdAt} />
              </span>
            </Cluster>
          }
        />
      </Cluster>

      {user.introduction && (
        <Card title="About">
          <Markdown html={user.introduction} />
        </Card>
      )}

      <Stats
        items={[
          ['Solved', stats.solvedProblemIds.length],
          ['Tried, unsolved', stats.triedProblemIds.length],
          ['Submissions', stats.submissions],
          ['Accepted', stats.accepted],
        ]}
      />

      <Grid columns={2}>
        <Card title="Solved problems">
          <ProblemLinks ids={stats.solvedProblemIds} empty="No solved problems yet." />
        </Card>
        <Card title="Tried but not solved">
          <ProblemLinks
            ids={stats.triedProblemIds}
            empty={
              stats.solvedProblemIds.length > 0 ? 'Every problem tried so far is solved.' : 'No problems tried yet.'
            }
          />
        </Card>
      </Grid>
      <p>
        <Link to={`/submissions?user=${encodeURIComponent(user.username)}`}>All submissions by {user.username} →</Link>
      </p>
    </Stack>
  );
}
