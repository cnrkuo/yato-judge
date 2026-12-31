import {
  AccessLevel,
  accepts,
  matchesTestcase,
  ProblemTagsSchema,
  ScoreMode,
  splitTags,
  TAG_MAX_LENGTH,
  TAGS_PER_PROBLEM,
} from '@yato/contract';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Form, Link, useNavigation, useSubmit } from 'react-router';
import { type ActionResult, api, load, submit } from '~/lib/api.server';
import { formatBytes } from '~/lib/files';
import { idParam } from '~/lib/params';
import { ACCESS_OPTIONS, formatSubtasks, parseAccess, parseSubtasks } from '~/lib/problem-form';
import { rich } from '~/lib/rich';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import {
  Button,
  Card,
  CardBody,
  CheckField,
  Cluster,
  Control,
  ControlLink,
  css,
  Empty,
  Field,
  Fieldset,
  FormFooter,
  Grid,
  Muted,
  Notice,
  PageHeader,
  Split,
  Stack,
  Switch,
} from '~/ui';
import { CodeInput, MarkdownInput } from '~/ui/code';
import { type Column, DataTable } from '~/ui/data-table';
import { Confirm } from '~/ui/overlays/confirm';
import type { Route } from './+types/problem-edit';

export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const problem = await load(request, (o) => api.problem.get({ id }, o));
  if (!problem.canEdit) throw new Response(m.problem_forbidden_edit(), { status: 403 });
  const [testcases, attachments] = await Promise.all([
    load(request, (o) => api.problem.listTestcases({ problemId: id }, o)),
    load(request, (o) => api.problem.listAttachments({ problemId: id }, o)),
  ]);
  return { problem, testcases, attachments };
}

const Intent = {
  SAVE: 'save',
  UPLOAD_TESTDATA: 'upload-testdata',
  CLEAR_TESTDATA: 'clear-testdata',
  ATTACH: 'attach',
  DETACH: 'detach',
  REJUDGE: 'rejudge',
  STATEMENT_PDF: 'statement-pdf',
  STATEMENT_MARKDOWN: 'statement-markdown',
  REPLACE_PACKAGE: 'replace-package',
} as const;

/** Each card of the page shows the outcome of the forms inside it. */
type Section = 'statement' | 'pdf' | 'testdata' | 'attachments' | 'package' | 'rejudge';

type Feedback = { section: Section } & ({ ok: true; message: string } | { ok: false; error: string });

function feedback<T>(section: Section, result: ActionResult<T>, message: (data: T) => string): Feedback {
  return result.ok ? { section, ok: true, message: message(result.data) } : { section, ok: false, error: result.error };
}

const failure = (section: Section, error: string): Feedback => ({ section, ok: false, error });

export async function action({ request, params }: Route.ActionArgs): Promise<Feedback> {
  const problemId = idParam(params.id);
  const form = await request.formData();
  const file = form.get('file');

  switch (form.get('intent')) {
    case Intent.SAVE: {
      const subtasks = parseSubtasks(String(form.get('subtasks') ?? ''));
      if (!subtasks) {
        return failure('statement', m.problem_subtasks_error());
      }
      const tags = splitTags(String(form.get('tags') ?? ''));
      if (!accepts(ProblemTagsSchema, tags)) {
        return failure(
          'statement',
          m.problem_tags_error({
            tagMax: formatNumber(TAG_MAX_LENGTH),
            tagsMax: formatNumber(TAGS_PER_PROBLEM),
          }),
        );
      }
      const result = await submit(request, (o) =>
        api.problem.update(
          {
            id: problemId,
            title: String(form.get('title') ?? ''),
            content: String(form.get('content') ?? ''),
            contentAccess: parseAccess(form.get('contentAccess')),
            tags,
            codeviewAccess: parseAccess(form.get('codeviewAccess')),
            submitOpen: form.get('submitOpen') === 'on',
            timeLimitMs: Number(form.get('timeLimitMs')),
            memoryLimitKb: Math.round(Number(form.get('memoryLimitMb')) * 1024),
            scoreMode: form.get('scoreMode') === ScoreMode.GROUP_MIN ? ScoreMode.GROUP_MIN : ScoreMode.AVERAGE,
            subtasks,
            // Browsers submit textareas with CRLF line breaks.
            checker: String(form.get('checker') ?? '').replaceAll('\r\n', '\n'),
            interactive: form.get('interactive') === 'on',
            strictOutput: form.get('strictOutput') === 'on',
          },
          o,
        ),
      );
      return feedback('statement', result, () => m.problem_saved());
    }
    case Intent.UPLOAD_TESTDATA: {
      if (!(file instanceof File) || file.size === 0) return failure('testdata', m.problem_choose_zip());
      const result = await submit(request, (o) => api.problem.uploadTestdata({ problemId, archive: file }, o));
      return feedback('testdata', result, ({ testcases }) =>
        m.problem_uploaded_testcases({ count: formatNumber(testcases) }),
      );
    }
    case Intent.CLEAR_TESTDATA: {
      const result = await submit(request, (o) => api.problem.clearTestdata({ problemId }, o));
      return feedback('testdata', result, () => m.problem_testcases_removed());
    }
    case Intent.ATTACH: {
      if (!(file instanceof File) || file.size === 0) return failure('attachments', m.problem_choose_file());
      const result = await submit(request, (o) => api.problem.uploadAttachment({ problemId, file }, o));
      return feedback('attachments', result, ({ name }) => m.problem_uploaded_file({ name }));
    }
    case Intent.DETACH: {
      const name = String(form.get('name'));
      const result = await submit(request, (o) => api.problem.deleteAttachment({ problemId, name }, o));
      return feedback('attachments', result, () => m.problem_deleted_file({ name }));
    }
    case Intent.STATEMENT_PDF: {
      if (!(file instanceof File) || file.size === 0) return failure('pdf', m.problem_choose_pdf());
      if (!/\.pdf$/i.test(file.name)) return failure('pdf', m.problem_pdf_only());
      const name = file.name;
      const uploaded = await submit(request, (o) => api.problem.uploadAttachment({ problemId, file }, o));
      if (!uploaded.ok) return feedback('pdf', uploaded, () => '');
      const updated = await submit(request, (o) => api.problem.update({ id: problemId, statementPdf: name }, o));
      return feedback('pdf', updated, () => m.problem_pdf_used({ name }));
    }
    case Intent.STATEMENT_MARKDOWN: {
      const result = await submit(request, (o) => api.problem.update({ id: problemId, statementPdf: null }, o));
      return feedback('pdf', result, () => m.problem_markdown_back());
    }
    case Intent.REPLACE_PACKAGE: {
      if (!(file instanceof File) || file.size === 0) return failure('package', m.problem_choose_package());
      const result = await submit(request, (o) => api.problem.importPackage({ file, problemId }, o));
      return feedback('package', result, () => m.problem_package_replaced());
    }
    case Intent.REJUDGE: {
      const result = await submit(request, (o) => api.submission.rejudgeProblem({ problemId }, o));
      return feedback('rejudge', result, ({ count }) =>
        count === 0 ? m.problem_rejudge_none() : m.problem_rejudge_queued({ count: formatNumber(count) }),
      );
    }
    default:
      return failure('statement', m.problem_unknown_action());
  }
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: m.board_edit_title_with({ title: loaderData?.problem.title ?? m.problem_edit_fallback() }) },
];

type Testcase = Route.ComponentProps['loaderData']['testcases'][number];

/** Names open a testcase's page; sizes download its files. */
const testcaseColumns = (problemId: number): Column<Testcase>[] => {
  const base = (t: Testcase) => `/problems/${problemId}/testcases/${t.id}`;
  return [
    { id: 'n', header: '#', kind: 'numeric', cell: (t) => t.ordinal + 1 },
    {
      id: 'name',
      header: () => m.problem_column_name(),
      cell: (t) => (
        <Link to={base(t)}>
          <code>{t.name}</code>
        </Link>
      ),
    },
    {
      id: 'input',
      header: () => m.problem_column_input(),
      align: 'right',
      cell: (t) => (
        <a href={`${base(t)}/input`} aria-label={m.problem_download_input({ name: t.name })}>
          {formatBytes(t.inputSize)}
        </a>
      ),
    },
    {
      id: 'answer',
      header: () => m.problem_column_answer(),
      align: 'right',
      cell: (t) => (
        <a href={`${base(t)}/answer`} aria-label={m.problem_download_answer({ name: t.name })}>
          {formatBytes(t.outputSize)}
        </a>
      ),
    },
  ];
};

export default function ProblemEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { problem, testcases, attachments } = loaderData;
  const navigation = useNavigation();
  const pending = navigation.state !== 'idle' ? String(navigation.formData?.get('intent') ?? '') : '';
  const notice = (section: Section) => (actionData?.section === section ? <Notice result={actionData} /> : null);

  return (
    <>
      <PageHeader
        title={m.problem_edit_title({ id: formatNumber(problem.id) })}
        actions={<ControlLink to={`/problems/${problem.id}`}>{m.problem_view()}</ControlLink>}
      />
      <Split aside="wide">
        <StatementCard problem={problem} testcases={testcases} notice={notice('statement')} pending={pending} />
        <Stack gap="lg">
          <StatementPdfCard problem={problem} notice={notice('pdf')} pending={pending} />
          <PackageCard problemId={problem.id} notice={notice('package')} pending={pending} />
          <TestcasesCard problemId={problem.id} testcases={testcases} notice={notice('testdata')} pending={pending} />
          <AttachmentsCard
            problemId={problem.id}
            attachments={attachments}
            notice={notice('attachments')}
            pending={pending}
          />
          <RejudgeCard notice={notice('rejudge')} pending={pending} />
        </Stack>
      </Split>
    </>
  );
}

type Problem = Route.ComponentProps['loaderData']['problem'];
type Attachment = Route.ComponentProps['loaderData']['attachments'][number];

/** The published guide to interactive problems. */
const INTERACTIVE_DOCS = 'https://github.com/cnrkuo/yato-judge/blob/master/docs/diving-deeper/interactive-problems.md';

/** What every card gets: the notice for its forms, and the intent being submitted. */
interface SectionProps {
  notice: ReactNode;
  pending: string;
}

function StatementCard({
  problem,
  testcases,
  notice,
  pending,
}: SectionProps & { problem: Problem; testcases: Testcase[] }) {
  // A pattern can match nothing because testdata is not uploaded yet; the editor still saves it.
  const unmatched = problem.subtasks.filter(
    (subtask) =>
      !testcases.some((testcase) => subtask.testcases.some((pattern) => matchesTestcase(pattern, testcase.name))),
  );
  const [interactive, setInteractive] = useState(problem.interactive);
  return (
    <Card title={m.problem_statement_card()}>
      <Form method="post">
        <Stack>
          <input type="hidden" name="intent" value={Intent.SAVE} />
          {notice}
          <Field label={m.ui_title()}>
            <input name="title" defaultValue={problem.title} maxLength={200} required />
          </Field>
          <Field label={m.problem_tags()} hint={m.problem_tags_hint()}>
            <input
              name="tags"
              defaultValue={problem.tags.join(', ')}
              placeholder={m.problem_tags_placeholder()}
              // Shows the normalised, sorted tags as they will be stored once you move on.
              onBlur={(event) => {
                event.currentTarget.value = splitTags(event.currentTarget.value).join(', ');
              }}
            />
          </Field>
          <Fieldset
            label={m.problem_statement()}
            hint={rich((inputs) => m.problem_statement_hint(inputs), {
              inline: <code>$x^2$</code>,
              block: <code>$$…$$</code>,
              figure: <code>![figure](figure.png)</code>,
              hidden: problem.statementPdf ? m.problem_statement_hidden_pdf() : null,
            })}>
            <MarkdownInput name="content" label={m.problem_statement()} rows={22} defaultValue={problem.content} />
          </Fieldset>

          <Grid columns={2}>
            <Field label={m.problem_statement_visible()}>
              <select name="contentAccess" defaultValue={problem.contentAccess}>
                {ACCESS_OPTIONS.map(([level, label]) => (
                  <option key={level} value={level}>
                    {label()}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={m.problem_code_visible()}>
              <select name="codeviewAccess" defaultValue={problem.codeviewAccess}>
                <option value={AccessLevel.OPEN}>{m.problem_access_everyone()}</option>
                <option value={AccessLevel.HIDDEN}>{m.problem_code_author_only()}</option>
              </select>
            </Field>
            <Field label={m.problem_time_limit_label()} hint={m.problem_time_limit_hint()}>
              <input
                name="timeLimitMs"
                type="number"
                min={100}
                max={60000}
                step={100}
                defaultValue={problem.timeLimitMs}
                required
              />
            </Field>
            <Field label={m.problem_memory_limit_label()}>
              <input
                name="memoryLimitMb"
                type="number"
                min={4}
                max={4096}
                defaultValue={Math.round(problem.memoryLimitKb / 1024)}
                required
              />
            </Field>
            <Field label={m.problem_scoring_label()}>
              <select name="scoreMode" defaultValue={problem.scoreMode}>
                <option value={ScoreMode.AVERAGE}>{m.problem_scoring_per_testcase_option()}</option>
                <option value={ScoreMode.GROUP_MIN}>{m.problem_scoring_subtasks_option()}</option>
              </select>
            </Field>
            <Field label={m.problem_subtasks_field()} hint={m.problem_subtasks_hint()}>
              <Stack gap="sm">
                <textarea
                  className={css.monoInput}
                  name="subtasks"
                  rows={4}
                  placeholder={'Small | 40 | small-* sample\nLarge | 60 | *'}
                  defaultValue={formatSubtasks(problem.subtasks)}
                />
                {unmatched.length > 0 && (
                  <ul>
                    {unmatched.map((subtask) => (
                      <li key={subtask.name}>
                        <Muted small>{m.problem_subtasks_no_match({ name: subtask.name })}</Muted>
                      </li>
                    ))}
                  </ul>
                )}
              </Stack>
            </Field>
          </Grid>

          <Switch
            name="interactive"
            defaultChecked={problem.interactive}
            label={m.problem_interactive()}
            onChange={(event) => setInteractive(event.currentTarget.checked)}
          />

          <Fieldset
            label={interactive ? m.problem_interactor_field() : m.problem_checker_field()}
            hint={
              interactive
                ? rich((inputs) => m.problem_interactor_hint(inputs), {
                    testlib: <code>testlib.h</code>,
                    command: <code>./interactor input /tmp/tout answer</code>,
                    input: <code>input</code>,
                    answer: <code>answer</code>,
                    docs: <a href={INTERACTIVE_DOCS}>{m.problem_interactor_docs()}</a>,
                  })
                : rich((inputs) => m.problem_checker_hint(inputs), {
                    testlib: <code>testlib.h</code>,
                    command: <code>checker &lt;input&gt; &lt;output&gt; &lt;answer&gt;</code>,
                    quitp: <code>quitp</code>,
                  })
            }>
            <CodeInput
              name="checker"
              label={interactive ? m.problem_interactor_field() : m.problem_checker_field()}
              language="cpp"
              required={false}
              rows={problem.checker ? 16 : 8}
              placeholder={
                interactive
                  ? '#include "testlib.h"\n\nint main(int argc, char* argv[]) {\n  registerInteraction(argc, argv);\n  …\n}'
                  : '#include "testlib.h"\n\nint main(int argc, char* argv[]) {\n  registerTestlibCmd(argc, argv);\n  …\n}'
              }
              defaultValue={problem.checker}
            />
          </Fieldset>

          <CheckField
            name="strictOutput"
            defaultChecked={problem.strictOutput}
            label={m.problem_exact_output()}
            hint={m.problem_exact_output_hint()}
          />

          <CheckField name="submitOpen" defaultChecked={problem.submitOpen} label={m.problem_submit_open()} />
        </Stack>
        <FormFooter sticky>
          <Button busy={pending === Intent.SAVE}>{m.problem_save()}</Button>
        </FormFooter>
      </Form>
    </Card>
  );
}

/** Downloads the whole problem, or replaces everything in it with a package. */
function PackageCard({ problemId, notice, pending }: SectionProps & { problemId: number }) {
  return (
    <Card title={m.problem_package_card()}>
      <Stack gap="sm">
        {notice}
        <Form method="post" encType="multipart/form-data">
          <Stack gap="sm">
            <input type="hidden" name="intent" value={Intent.REPLACE_PACKAGE} />
            <Muted small>{m.problem_package_replace_notice()}</Muted>
            <Control>
              <input
                type="file"
                name="file"
                accept=".zip,application/zip"
                aria-label={m.problem_package_replace_label()}
                required
              />
            </Control>
          </Stack>
          <FormFooter>
            <Button variant="secondary" busy={pending === Intent.REPLACE_PACKAGE}>
              {m.problem_package_replace()}
            </Button>
            {/* A download, not a page: a plain link. */}
            <a className={css.controlLink} href={`/problems/${problemId}/package.zip`}>
              {m.problem_package_download()}
            </a>
          </FormFooter>
        </Form>
      </Stack>
    </Card>
  );
}

/** Upload a PDF as an attachment and make it the statement, or go back to the Markdown. */
function StatementPdfCard({ problem, notice, pending }: SectionProps & { problem: Problem }) {
  return (
    <Card title={m.problem_pdf_card()}>
      <Stack gap="sm">
        {notice}
        {problem.statementPdf ? (
          <>
            <p>
              {rich((inputs) => m.problem_pdf_shown(inputs), {
                name: (
                  <a href={`/problems/${problem.id}/attachments/${problem.statementPdf}`}>{problem.statementPdf}</a>
                ),
              })}
            </p>
            <Form method="post">
              <input type="hidden" name="intent" value={Intent.STATEMENT_MARKDOWN} />
              <FormFooter>
                <Button variant="secondary" busy={pending === Intent.STATEMENT_MARKDOWN}>
                  {m.problem_use_markdown()}
                </Button>
              </FormFooter>
            </Form>
          </>
        ) : (
          <Form method="post" encType="multipart/form-data">
            <Stack gap="sm">
              <input type="hidden" name="intent" value={Intent.STATEMENT_PDF} />
              <Control>
                <input
                  type="file"
                  name="file"
                  accept="application/pdf,.pdf"
                  aria-label={m.problem_pdf_label()}
                  required
                />
              </Control>
            </Stack>
            <FormFooter>
              <Button variant="secondary" busy={pending === Intent.STATEMENT_PDF}>
                {m.problem_use_pdf()}
              </Button>
            </FormFooter>
          </Form>
        )}
      </Stack>
    </Card>
  );
}

function TestcasesCard({
  problemId,
  testcases,
  notice,
  pending,
}: SectionProps & { problemId: number; testcases: Testcase[] }) {
  const submit = useSubmit();
  return (
    <Card flush title={m.problem_testcases_card({ count: formatNumber(testcases.length) })}>
      <CardBody>
        <Form method="post" encType="multipart/form-data">
          <Stack gap="sm">
            {notice}
            <input type="hidden" name="intent" value={Intent.UPLOAD_TESTDATA} />
            <Control>
              <input
                type="file"
                name="file"
                accept=".zip,application/zip"
                aria-label={m.problem_testdata_label()}
                required
              />
            </Control>
            <small>
              {rich((inputs) => m.problem_testdata_hint(inputs), {
                in: <code>name.in</code>,
                ans: <code>name.ans</code>,
                out: <code>.out</code>,
              })}
            </small>
          </Stack>
          <FormFooter>
            <Button variant="secondary" busy={pending === Intent.UPLOAD_TESTDATA}>
              {m.problem_upload_testcases()}
            </Button>
            {testcases.length > 0 && (
              <Confirm
                trigger={
                  <Button type="button" variant="danger">
                    {m.problem_remove_all()}
                  </Button>
                }
                title={m.problem_remove_all_title()}
                confirmLabel={m.problem_remove_all_confirm()}
                onConfirm={() => submit({ intent: Intent.CLEAR_TESTDATA }, { method: 'post' })}>
                {m.problem_remove_all_body()}
              </Confirm>
            )}
          </FormFooter>
        </Form>
      </CardBody>
      <DataTable
        data={testcases}
        columns={testcaseColumns(problemId)}
        rowKey={(t) => t.id}
        empty={<Empty>{m.problem_no_testcases()}</Empty>}
      />
    </Card>
  );
}

function AttachmentsCard({
  problemId,
  attachments,
  notice,
  pending,
}: SectionProps & { problemId: number; attachments: Attachment[] }) {
  return (
    <Card title={m.problem_attachments_card_title()}>
      <Stack gap="sm">
        {notice}
        <Form method="post" encType="multipart/form-data">
          <input type="hidden" name="intent" value={Intent.ATTACH} />
          <Control>
            <input type="file" name="file" aria-label={m.problem_attachment_label()} required />
          </Control>
          <FormFooter>
            <Button variant="secondary" busy={pending === Intent.ATTACH}>
              {m.problem_upload()}
            </Button>
          </FormFooter>
        </Form>
        {attachments.map((file) => (
          <Cluster key={file.name} justify="between">
            <a href={`/problems/${problemId}/attachments/${file.name}`}>{file.name}</a>
            <Cluster>
              <Muted small>{m.submissions_memory_kb({ count: formatNumber(Math.ceil(file.size / 1024)) })}</Muted>
              <Form method="post">
                <input type="hidden" name="name" value={file.name} />
                <Button
                  variant="danger"
                  size="sm"
                  name="intent"
                  value={Intent.DETACH}
                  aria-label={m.problem_delete_file({ name: file.name })}>
                  {m.problem_delete()}
                </Button>
              </Form>
            </Cluster>
          </Cluster>
        ))}
      </Stack>
    </Card>
  );
}

function RejudgeCard({ notice, pending }: SectionProps) {
  return (
    <Card title={m.problem_rejudge_card()}>
      <Form method="post">
        <Stack gap="sm">
          {notice}
          <Muted small>{m.problem_rejudge_hint()}</Muted>
        </Stack>
        <FormFooter>
          <Button variant="secondary" name="intent" value={Intent.REJUDGE} busy={pending === Intent.REJUDGE}>
            {m.problem_rejudge_all()}
          </Button>
        </FormFooter>
      </Form>
    </Card>
  );
}
