import { index, layout, prefix, type RouteConfig, type RouteConfigEntry, route } from '@react-router/dev/routes';

const routes: RouteConfigEntry[] = [
  index('routes/home.tsx'),
  route('about', 'routes/about.tsx'),

  route('login', 'routes/login.tsx'),
  route('register', 'routes/register.tsx'),
  route('logout', 'routes/logout.ts'),
  route('settings', 'routes/settings.tsx'),
  route('users/:username', 'routes/user.tsx'),

  ...prefix('problems', [
    index('routes/problems.tsx'),
    route('import', 'routes/problem-import.tsx'),
    route(':id', 'routes/problem.tsx'),
    route(':id/package.zip', 'routes/problem-package.ts'),
    route(':id/edit', 'routes/problem-edit.tsx'),
    route(':id/attachments/:name', 'routes/problem-attachment.ts'),
    route(':id/testcases/:testcaseId', 'routes/problem-testcase.tsx'),
    route(':id/testcases/:testcaseId/:file', 'routes/problem-testcase-file.ts'),
  ]),

  ...prefix('submissions', [index('routes/submissions.tsx'), route(':id', 'routes/submission.tsx')]),

  ...prefix('contests', [
    index('routes/contests.tsx'),
    route('new', 'routes/contest-new.tsx'),
    route(':id', 'routes/contest.tsx'),
    route(':id/edit', 'routes/contest-edit.tsx'),
    route(':id/scoreboard', 'routes/contest-scoreboard.tsx'),
    route(':id/scoreboard.csv', 'routes/contest-scoreboard-csv.ts'),
  ]),

  ...prefix('scoreboards', [
    index('routes/boards.tsx'),
    route('new', 'routes/board-new.tsx'),
    route(':id', 'routes/board.tsx'),
    route(':id/edit', 'routes/board-edit.tsx'),
  ]),

  route('admin', 'routes/admin.tsx'),
  route('admin/users/:username', 'routes/admin-user.tsx'),

  route('reference/*', 'routes/cpp-reference.tsx'),

  route('rpc/*', 'routes/rpc.ts'),

  route('*', 'routes/not-found.tsx'),
];

export default [layout('routes/error-boundary.tsx', routes)] satisfies RouteConfig;
