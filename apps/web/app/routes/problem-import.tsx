import { UserLevel } from '@yato/contract';
import { Form, redirect } from 'react-router';
import { api, load, submit } from '~/lib/api.server';
import { m } from '~/paraglide/messages';
import { Button, Card, Control, FormFooter, Measure, Notice, PageHeader, Stack } from '~/ui';
import type { Route } from './+types/problem-import';

export async function loader({ request }: Route.LoaderArgs) {
  const me = await load(request, (o) => api.auth.me(undefined, o));
  if (!me) throw redirect(`/login?next=${encodeURIComponent('/problems/import')}`);
  if (me.level < UserLevel.ADMIN) throw new Response(m.problem_forbidden_import(), { status: 403 });
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const file = (await request.formData()).get('file');
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: m.problem_choose_package() };
  const result = await submit(request, (o) => api.problem.importPackage({ file }, o));
  return result.ok ? redirect(`/problems/${result.data.id}/edit`) : result;
}

export const meta: Route.MetaFunction = () => [{ title: m.problem_import_title() }];

export default function ProblemImport({ actionData }: Route.ComponentProps) {
  return (
    <Measure size="page">
      <PageHeader title={m.problem_import_title()} meta={m.problem_import_meta()} />
      <Card>
        <Form method="post" encType="multipart/form-data">
          <Stack gap="sm">
            <Notice result={actionData} />
            <Control>
              <input
                type="file"
                name="file"
                accept=".zip,application/zip"
                aria-label={m.problem_package_label()}
                required
              />
            </Control>
          </Stack>
          <FormFooter>
            <Button>{m.problem_import()}</Button>
          </FormFooter>
        </Form>
      </Card>
    </Measure>
  );
}
