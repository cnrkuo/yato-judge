import { UserLevel } from '@yato/contract';
import { Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { ProblemGrid } from '~/components/problem-grid';
import { api, load } from '~/lib/api.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { Badge, Card, Cluster, css, Empty, PageHeader, Stack, Stats, Time } from '~/ui';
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

      <Card title="Problems">
        {stats.lastProblemId > 0 ? (
          <ProblemGrid last={stats.lastProblemId} solved={stats.solvedProblemIds} tried={stats.triedProblemIds} />
        ) : (
          <Empty>No problems yet.</Empty>
        )}
      </Card>
      <p>
        <Link to={`/submissions?user=${encodeURIComponent(user.username)}`}>All submissions by {user.username} →</Link>
      </p>
    </Stack>
  );
}
