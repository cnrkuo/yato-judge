import { UserLevel } from '@yato/contract';
import { Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { api, load } from '~/lib/api.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import { Badge, ButtonLink, Card, Cluster, css, Empty, Grid, PageHeader, Stack, Stats, Time } from '~/ui';
import type { Route } from './+types/user';

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await load(request, (o) => api.user.get({ username: params.username }, o));
  // The Markdown source stays on the server; the page only needs the HTML.
  const introduction = user.introduction ? await renderMarkdown(user.introduction) : null;
  return { ...user, introduction };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.username ?? m.user_meta_fallback() }];

function role(level: UserLevel): string | null {
  if (level >= UserLevel.ROOT) return m.level_root();
  if (level >= UserLevel.ADMIN) return m.level_admin();
  if (level <= UserLevel.BANNED) return m.level_banned();
  return null;
}

function ProblemLinks({ ids }: { ids: number[] }) {
  if (ids.length === 0) return <Empty>{m.user_nothing_yet()}</Empty>;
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
              <span>{rich(m.user_joined, { time: <Time value={user.createdAt} /> })}</span>
            </Cluster>
          }
        />
      </Cluster>

      {user.introduction && (
        <Card title={m.user_about()}>
          <Markdown html={user.introduction} />
        </Card>
      )}

      <Stats
        items={[
          [m.user_stat_solved(), stats.solvedProblemIds.length],
          [m.user_stat_tried(), stats.triedProblemIds.length],
          [m.user_stat_submissions(), stats.submissions],
          [m.user_stat_accepted(), stats.accepted],
        ]}
      />

      <Grid columns={2}>
        <Card title={m.user_solved_problems()}>
          <ProblemLinks ids={stats.solvedProblemIds} />
        </Card>
        <Card title={m.user_tried_problems()}>
          <ProblemLinks ids={stats.triedProblemIds} />
        </Card>
      </Grid>
      <p>
        <Link to={`/submissions?user=${encodeURIComponent(user.username)}`}>
          {m.user_all_submissions({ username: user.username })}
        </Link>
      </p>
    </Stack>
  );
}
