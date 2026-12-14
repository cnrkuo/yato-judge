import { TESTDATA_PREVIEW_BYTES } from '@yato/contract';
import { Link } from 'react-router';
import { api, load } from '~/lib/api.server';
import { formatBytes } from '~/lib/files';
import { highlight } from '~/lib/highlight.server';
import { idParam } from '~/lib/params';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import { Card, Cluster, ControlLink, Grid, Muted, PageHeader, Stack } from '~/ui';
import { CodeView } from '~/ui/code';
import type { Route } from './+types/problem-testcase';

/**
 * One testcase of a problem, for those who may edit it: the start of its
 * input and expected answer, and both files to download whole.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const problemId = idParam(params.id);
  const testcaseId = idParam(params.testcaseId);
  const [problem, testcases, preview] = await Promise.all([
    load(request, (o) => api.problem.get({ id: problemId }, o)),
    load(request, (o) => api.problem.listTestcases({ problemId }, o)),
    load(request, (o) => api.problem.previewTestcase({ problemId, testcaseId }, o)),
  ]);
  const { testcase } = preview;

  const show = async (kind: 'input' | 'answer', file: typeof preview.input, size: number) => ({
    kind,
    size,
    truncated: file.truncated,
    binary: file.binary,
    // The text stays on the server; the page gets it as HTML with line numbers.
    html: file.binary || size === 0 ? null : await highlight(file.text, 'text'),
  });
  const files = await Promise.all([
    show('input', preview.input, testcase.inputSize),
    show('answer', preview.output, testcase.outputSize),
  ]);

  const index = testcases.findIndex((t) => t.id === testcase.id);
  return {
    problem: { id: problem.id, title: problem.title },
    testcase,
    count: testcases.length,
    previous: index > 0 ? (testcases[index - 1]?.id ?? null) : null,
    next: index >= 0 ? (testcases[index + 1]?.id ?? null) : null,
    files,
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  {
    title: loaderData
      ? `${m.problem_testcase_title({ name: loaderData.testcase.name })} · ${loaderData.problem.title}`
      : m.problem_testcase_word(),
  },
];

type TestFile = Route.ComponentProps['loaderData']['files'][number];

const LABEL: Record<TestFile['kind'], () => string> = {
  input: () => m.problem_testcase_input(),
  answer: () => m.problem_testcase_answer(),
};

function FileCard({ file, href }: { file: TestFile; href: string }) {
  return (
    <Card
      title={
        <>
          {LABEL[file.kind]()} <Muted small>{formatBytes(file.size)}</Muted>
        </>
      }
      actions={
        // A plain link: the file is a download, not a page.
        <a href={href}>{m.problem_download()}</a>
      }>
      {file.binary ? (
        <Muted>{m.problem_file_not_text()}</Muted>
      ) : file.html === null ? (
        <Muted>{m.problem_file_empty()}</Muted>
      ) : (
        <Stack gap="sm">
          <CodeView html={file.html} scroll />
          {file.truncated && (
            <Muted small>
              {m.problem_file_truncated({
                shown: formatBytes(TESTDATA_PREVIEW_BYTES),
                size: formatBytes(file.size),
              })}
            </Muted>
          )}
        </Stack>
      )}
    </Card>
  );
}

export default function ProblemTestcase({ loaderData }: Route.ComponentProps) {
  const { problem, testcase, count, previous, next, files } = loaderData;
  const base = `/problems/${problem.id}/testcases`;
  return (
    <>
      <PageHeader
        title={m.problem_testcase_title({ name: testcase.name })}
        meta={
          <Cluster>
            {rich((inputs) => m.problem_testcase_position(inputs), {
              number: String(testcase.ordinal + 1),
              count: String(count),
              problem: (
                <Link to={`/problems/${problem.id}`}>
                  #{problem.id} {problem.title}
                </Link>
              ),
            })}
          </Cluster>
        }
        actions={
          <>
            {previous !== null && <ControlLink to={`${base}/${previous}`}>{m.problem_previous()}</ControlLink>}
            {next !== null && <ControlLink to={`${base}/${next}`}>{m.problem_next()}</ControlLink>}
            <ControlLink to={`/problems/${problem.id}/edit`}>{m.problem_all_testcases()}</ControlLink>
          </>
        }
      />
      <Grid columns={2}>
        {files.map((file) => (
          <FileCard key={file.kind} file={file} href={`${base}/${testcase.id}/${file.kind}`} />
        ))}
      </Grid>
    </>
  );
}
