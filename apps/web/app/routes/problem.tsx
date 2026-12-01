import { AccessLevel, LANGUAGES, ScoreMode } from '@yato/contract';
import { Form, Link, redirect, useNavigation } from 'react-router';
import { ContestNav } from '~/components/contest-nav';
import { Markdown } from '~/components/markdown';
import { api, load, submit } from '~/lib/api.server';
import { contestNav } from '~/lib/contest-nav.server';
import { renderMarkdown } from '~/lib/markdown.server';
import { idParam, positive } from '~/lib/params';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  Cluster,
  Muted,
  Notice,
  PageHeader,
  Split,
  Stack,
  UserLink,
  useRoot,
  VerdictBadge,
} from '~/ui';
import { CodeInput, LanguageSelect, languageName, parseLanguage } from '~/ui/code';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/problem';

export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const [problem, stats, attachments, nav] = await Promise.all([
    load(request, (o) => api.problem.get({ id }, o)),
    load(request, (o) => api.problem.stats({ id }, o)),
    load(request, (o) => api.problem.listAttachments({ problemId: id }, o)),
    contestNav(request),
  ]);
  // Only a contest that has this problem gets its bar on this page.
  const contest = nav?.problems.some((p) => p.problemId === id) ? nav : null;
  const statement = await renderMarkdown(problem.content, { assetBase: `/problems/${problem.id}/attachments` });
  // The Markdown source stays on the server; the page only needs the HTML.
  return { problem: { ...problem, content: undefined }, statement, stats, attachments, contest };
}

export async function action({ request, params }: Route.ActionArgs) {
  const form = await request.formData();
  const result = await submit(request, (o) =>
    api.submission.create(
      {
        problemId: idParam(params.id),
        language: parseLanguage(form.get('language')),
        code: String(form.get('code') ?? ''),
      },
      o,
    ),
  );
  // Submitted from a contest: the submission page keeps the contest bar.
  const contest = positive(new URL(request.url).searchParams.get('contest'));
  const inContest = contest === undefined ? '' : `&contest=${contest}`;
  return result.ok ? redirect(`/submissions/${result.data.id}?new=1${inContest}`) : result;
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: loaderData ? `${loaderData.problem.id}. ${loaderData.problem.title}` : m.problem_meta_fallback() },
];

type Stats = Route.ComponentProps['loaderData']['stats'];

const subtaskColumns: Column<{ index: number; points: number; count: number }>[] = [
  { id: 'n', header: '#', cell: (g) => g.index + 1 },
  { id: 'count', header: m.column_testcases, align: 'right', cell: (g) => g.count },
  { id: 'points', header: m.column_points, align: 'right', cell: (g) => g.points },
];

const fastestColumns: Column<Stats['fastest'][number]>[] = [
  { id: 'user', header: m.column_user, cell: (r) => <UserLink user={r.user} /> },
  { id: 'language', header: m.column_language, cell: (r) => <Muted>{languageName(r.language)}</Muted> },
  {
    id: 'time',
    header: m.column_time,
    align: 'right',
    cell: (r) => <Link to={`/submissions/${r.submissionId}`}>{r.timeMs} ms</Link>,
  },
];

export default function Problem({ loaderData, actionData }: Route.ComponentProps) {
  const { problem, statement, stats, attachments, contest } = loaderData;
  const { user } = useRoot();
  const busy = useNavigation().state === 'submitting';
  const total = stats.verdicts.reduce((sum, row) => sum + row.count, 0);
  const verdictColumns: Column<Stats['verdicts'][number]>[] = [
    { id: 'verdict', header: m.column_verdict, cell: (r) => <VerdictBadge verdict={r.verdict} long /> },
    { id: 'count', header: m.column_count, align: 'right', cell: (r) => r.count },
    {
      id: 'share',
      header: m.column_share,
      align: 'right',
      cell: (r) => <Muted>{Math.round((100 * r.count) / total)}%</Muted>,
    },
  ];

  return (
    <>
      {contest && <ContestNav contest={contest} current={problem.id} />}
      <PageHeader
        title={
          <>
            <Muted>#{problem.id}</Muted> {problem.title}
          </>
        }
        meta={
          <Cluster>
            <span>{m.problem_time_limit({ ms: problem.timeLimitMs })}</span>
            <span>{m.problem_memory_limit({ mb: Math.round(problem.memoryLimitKb / 1024) })}</span>
            <span>
              {problem.scoreMode === ScoreMode.GROUP_MIN ? m.problem_scoring_subtask() : m.problem_scoring_testcase()}
            </span>
            {problem.hasChecker && <span>{m.problem_special_judge()}</span>}
            <span>{rich(m.common_by, { owner: <UserLink user={problem.owner} /> })}</span>
            {problem.contentAccess !== AccessLevel.OPEN && <Badge>{m.problems_hidden_badge()}</Badge>}
          </Cluster>
        }
        actions={
          <>
            <ButtonLink to={`/submissions?problem=${problem.id}`}>{m.nav_submissions()}</ButtonLink>
            {problem.canEdit && <ButtonLink to="edit">{m.common_edit()}</ButtonLink>}
          </>
        }
      />

      <Split>
        <Stack gap="lg">
          <Card>{statement ? <Markdown html={statement} /> : <Muted>{m.problem_no_statement()}</Muted>}</Card>

          <Card title={m.problem_submit_title()}>
            {problem.canSubmit ? (
              <Form method="post">
                <Stack gap="sm">
                  <Notice result={actionData} />
                  <CodeInput />
                  <Cluster>
                    <LanguageSelect languages={problem.languages} />
                    <Button busy={busy}>{m.problem_submit()}</Button>
                    {problem.languages.length < LANGUAGES.length && (
                      <Muted small>{m.problem_languages_restricted()}</Muted>
                    )}
                  </Cluster>
                </Stack>
              </Form>
            ) : user ? (
              <Muted>{m.problem_submissions_closed()}</Muted>
            ) : (
              <Muted>
                {rich(m.problem_log_in_to_submit, {
                  login: <Link to={`/login?next=/problems/${problem.id}`}>{m.nav_log_in()}</Link>,
                })}
              </Muted>
            )}
          </Card>
        </Stack>

        <Stack gap="lg">
          {problem.scoreMode === ScoreMode.GROUP_MIN && problem.scoreGroups.length > 0 && (
            <Card flush title={m.problem_subtasks()}>
              <DataTable
                data={problem.scoreGroups.map(([points, count], index) => ({ index, points, count }))}
                columns={subtaskColumns}
                rowKey={(g) => g.index}
                empty={null}
              />
            </Card>
          )}

          {attachments.length > 0 && (
            <Card title={m.problem_attachments()}>
              <Stack gap="xs">
                {attachments.map((file) => (
                  <Cluster key={file.name} justify="between">
                    <a href={`/problems/${problem.id}/attachments/${file.name}`}>{file.name}</a>
                    <Muted small>{Math.ceil(file.size / 1024)} KB</Muted>
                  </Cluster>
                ))}
              </Stack>
            </Card>
          )}

          <Card flush title={m.problem_statistics()}>
            <DataTable
              data={stats.verdicts}
              columns={verdictColumns}
              rowKey={(r) => r.verdict}
              empty={
                <CardBody>
                  <Muted>{m.problem_no_submissions()}</Muted>
                </CardBody>
              }
            />
          </Card>

          {stats.fastest.length > 0 && (
            <Card flush title={m.problem_fastest()}>
              <DataTable data={stats.fastest} columns={fastestColumns} rowKey={(r) => r.submissionId} empty={null} />
            </Card>
          )}
        </Stack>
      </Split>
    </>
  );
}
