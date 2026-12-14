import { LANGUAGES, ScoreMode } from '@yato/contract';
import { Form, Link, redirect, useNavigation } from 'react-router';
import { ContestBar, inContest } from '~/components/contest-nav';
import { Markdown } from '~/components/markdown';
import { api, load, submit } from '~/lib/api.server';
import { contestNav } from '~/lib/contest-nav.server';
import { problemDetails, problemSummary } from '~/lib/details';
import { renderMarkdown, sampleLabels } from '~/lib/markdown.server';
import { idParam, positive } from '~/lib/params';
import { rich } from '~/lib/rich';
import { formatNumber, formatPercentWhole } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  CardBody,
  Cluster,
  Details,
  FormFooter,
  LinkTabs,
  Muted,
  Notice,
  PageHeader,
  Split,
  Stack,
  UserLink,
  useRoot,
  VerdictBadge,
} from '~/ui';
import { CodeInput, LanguageSelect, LoadFromFile, languageName, parseLanguage } from '~/ui/code';
import { type Column, DataTable } from '~/ui/data-table';
import { PdfViewer } from '~/ui/pdf';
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
  // A PDF statement takes the Markdown's place; its source stays stored for when it returns.
  const statement = problem.statementPdf
    ? ''
    : await renderMarkdown(problem.content, {
        assetBase: `/problems/${problem.id}/attachments`,
        sampleLabels: sampleLabels(),
      });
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
  { title: loaderData ? `${loaderData.problem.id}. ${loaderData.problem.title}` : m.problem_word() },
];

type Stats = Route.ComponentProps['loaderData']['stats'];

const subtaskColumns: Column<{ index: number; name: string; points: number; testcases: string[] }>[] = [
  { id: 'n', header: '#', kind: 'numeric', cell: (g) => g.index + 1 },
  { id: 'name', header: () => m.problem_column_name(), cell: (g) => g.name },
  {
    id: 'testcases',
    header: () => m.submission_testcases(),
    cell: (g) => <code>{g.testcases.join(', ')}</code>,
  },
  { id: 'points', header: () => m.submission_points(), align: 'right', cell: (g) => formatNumber(g.points) },
];

const fastestColumns: Column<Stats['fastest'][number]>[] = [
  { id: 'user', header: () => m.problem_user(), cell: (r) => <UserLink user={r.user} /> },
  { id: 'language', header: () => m.ui_language(), cell: (r) => <Muted>{languageName(r.language)}</Muted> },
  {
    id: 'time',
    header: () => m.scoreboard_time(),
    align: 'right',
    cell: (r) => (
      <Link to={`/submissions/${r.submissionId}`}>{m.submissions_time_ms({ count: formatNumber(r.timeMs) })}</Link>
    ),
  },
];

export default function Problem({ loaderData, actionData }: Route.ComponentProps) {
  const { problem, statement, stats, attachments, contest } = loaderData;
  const { user } = useRoot();
  const busy = useNavigation().state === 'submitting';
  const total = stats.verdicts.reduce((sum, row) => sum + row.count, 0);
  // Inside a contest the problem goes by its letter there.
  const tag = contest?.problems.find((p) => p.problemId === problem.id)?.tag;
  const verdictColumns: Column<Stats['verdicts'][number]>[] = [
    { id: 'verdict', header: () => m.problem_verdict(), cell: (r) => <VerdictBadge verdict={r.verdict} long /> },
    { id: 'count', header: () => m.problem_count(), align: 'right', cell: (r) => formatNumber(r.count) },
    {
      id: 'share',
      header: () => m.problem_share(),
      align: 'right',
      cell: (r) => <Muted>{formatPercentWhole(total ? r.count / total : 0)}</Muted>,
    },
  ];

  return (
    <>
      {contest && <ContestBar contest={contest} current={problem.id} />}
      <PageHeader
        title={
          tag ? (
            <>
              {tag} · {problem.title}
            </>
          ) : (
            <>
              <Muted>#{problem.id}</Muted> {problem.title}
            </>
          )
        }
        meta={problemSummary(problem)}
        tabs={
          <LinkTabs
            label={m.problem_nav({ title: problem.title })}
            tabs={[
              { to: `/problems/${problem.id}${inContest(contest)}`, label: m.problem_statement(), current: true },
              { to: `/submissions?problem=${problem.id}`, label: m.problem_submissions(), current: false },
              ...(problem.canEdit
                ? [{ to: `/problems/${problem.id}/edit`, label: m.problem_edit(), current: false }]
                : []),
            ]}
          />
        }
      />

      <Split>
        <Stack gap="lg">
          <Card>
            {problem.statementPdf ? (
              <PdfViewer
                src={`/problems/${problem.id}/attachments/${problem.statementPdf}`}
                title={m.problem_statement_title({ title: problem.title })}
              />
            ) : statement ? (
              <Markdown html={statement} />
            ) : (
              <Muted>{m.problem_no_statement()}</Muted>
            )}
          </Card>

          <Card title={m.problem_submit_card()}>
            {problem.canSubmit ? (
              <Form method="post">
                <Stack gap="sm">
                  <Notice result={actionData} />
                  <CodeInput fromFile={false} />
                </Stack>
                <FormFooter end={<Button busy={busy}>{m.problem_submit()}</Button>}>
                  <LanguageSelect languages={problem.languages} />
                  <LoadFromFile />
                  {problem.languages.length < LANGUAGES.length && <Muted small>{m.problem_only_languages()}</Muted>}
                </FormFooter>
              </Form>
            ) : user ? (
              <Muted>{m.problem_closed()}</Muted>
            ) : (
              <Muted>
                {rich((inputs) => m.problem_login_to_submit(inputs), {
                  login: <Link to={`/login?next=/problems/${problem.id}`}>{m.nav_login()}</Link>,
                })}
              </Muted>
            )}
          </Card>
        </Stack>

        <Stack gap="lg">
          <Card title={m.problem_details_card()}>
            <Details
              items={[...problemDetails(problem), [m.problem_author(), <UserLink key="owner" user={problem.owner} />]]}
            />
          </Card>

          {problem.scoreMode === ScoreMode.GROUP_MIN && problem.subtasks.length > 0 && (
            <Card flush title={m.problem_subtasks_card()}>
              <DataTable
                data={problem.subtasks.map((subtask, index) => ({ ...subtask, index }))}
                columns={subtaskColumns}
                rowKey={(g) => g.index}
                empty={null}
              />
            </Card>
          )}

          {attachments.length > 0 && (
            <Card title={m.problem_attachments_card()}>
              <Stack gap="xs">
                {attachments.map((file) => (
                  <Cluster key={file.name} justify="between">
                    <a href={`/problems/${problem.id}/attachments/${file.name}`}>{file.name}</a>
                    <Muted small>{m.submissions_memory_kb({ count: formatNumber(Math.ceil(file.size / 1024)) })}</Muted>
                  </Cluster>
                ))}
              </Stack>
            </Card>
          )}

          <Card flush title={m.problem_statistics_card()}>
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
            <Card flush title={m.problem_fastest_card()}>
              <DataTable data={stats.fastest} columns={fastestColumns} rowKey={(r) => r.submissionId} empty={null} />
            </Card>
          )}
        </Stack>
      </Split>
    </>
  );
}
