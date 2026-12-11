import { api, load } from '~/lib/api.server';
import { idParam } from '~/lib/params';
import type { Route } from './+types/problem-package';

/** Streams a problem's `yato/1` package as a download; the API checks who may export it. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const file = await load(request, (o) => api.problem.exportPackage({ problemId: id }, o));
  return new Response(file.stream(), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="problem-${id}.zip"`,
      'Content-Length': String(file.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
