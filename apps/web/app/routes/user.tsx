import { UserLevel } from '@yato/contract';
import { Link } from 'react-router';
import { Markdown } from '~/components/markdown';
import { ProblemGrid } from '~/components/problem-grid';
import { api, load } from '~/lib/api.server';
import { renderMarkdown, sampleLabels } from '~/lib/markdown.server';
import { rich } from '~/lib/rich';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import { Badge, Card, Cluster, css, Empty, PageHeader, Stack, Stats, Time } from '~/ui';
import type { Route } from './+types/user';

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await load(request, (o) => api.user.get({ username: params.username }, o));
  // The Markdown source stays on the server; the page only needs the HTML.
  const introduction = user.introduction
    ? await renderMarkdown(user.introduction, { sampleLabels: sampleLabels() })
    : null;
  return { ...user, introduction };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.username ?? m.user_word() }];

function role(level: UserLevel): string | null {
  if (level >= UserLevel.ROOT) return m.user_role_owner();
  if (level >= UserLevel.ADMIN) return m.user_role_admin();
  if (level <= UserLevel.BANNED) return m.user_role_banned();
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
              {badge && <Badge tone="info">{badge}</Badge>}
              {user.nickname && <span>{user.nickname}</span>}
              <span>{rich((inputs) => m.user_joined(inputs), { time: <Time value={user.createdAt} /> })}</span>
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
          [m.problem_solved(), formatNumber(stats.solvedProblemIds.length), { mono: true }],
          [m.problem_tried(), formatNumber(stats.triedProblemIds.length), { mono: true }],
          [m.problems_submissions(), formatNumber(stats.submissions), { mono: true }],
          [m.verdict_ac(), formatNumber(stats.accepted), { mono: true }],
        ]}
      />

      <Card title={m.user_problems()}>
        {stats.lastProblemId > 0 ? (
          <ProblemGrid last={stats.lastProblemId} solved={stats.solvedProblemIds} tried={stats.triedProblemIds} />
        ) : (
          <Empty>{m.user_no_problems()}</Empty>
        )}
      </Card>
      <p>
        <Link to={`/submissions?user=${encodeURIComponent(user.username)}`}>
          {m.user_all_submissions({ username: user.username })}
        </Link>
      </p>
    </Stack>
  );
}
