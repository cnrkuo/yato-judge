import type { Toolchain } from '@yato/contract';
import { type Maintainer, maintainers } from '~/lib/about-content';
import { api, load } from '~/lib/api.server';
import { m } from '~/paraglide/messages';
import { Card, Empty, Muted, PageHeader, Split, Stack } from '~/ui';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/about';

export const meta: Route.MetaFunction = () => [{ title: m.about_title() }];

export async function loader({ request }: Route.LoaderArgs) {
  return { toolchains: await load(request, (options) => api.about.toolchains(undefined, options)) };
}

const maintainerColumns: Column<Maintainer>[] = [
  { id: 'name', header: () => m.about_column_name(), cell: (maintainer) => maintainer.name },
  { id: 'role', header: () => m.about_column_role(), cell: (maintainer) => maintainer.role },
  {
    id: 'affiliation',
    header: () => m.about_column_affiliation(),
    cell: (maintainer) => maintainer.affiliation,
  },
];

const toolchainColumns: Column<Toolchain>[] = [
  { id: 'name', header: () => m.about_column_toolchain(), cell: (toolchain) => toolchain.name },
  { id: 'version', header: () => m.about_column_version(), cell: (toolchain) => toolchain.version },
  { id: 'standard', header: () => m.about_column_standard(), cell: (toolchain) => toolchain.standard },
];

interface AboutViewProps {
  prose: string;
  maintainers: Maintainer[];
  toolchains: Toolchain[];
}

export function AboutView({ prose, maintainers, toolchains }: AboutViewProps) {
  return (
    <>
      <PageHeader title={m.about_title()} />
      <Split aside="wide">
        <Card title={m.about_introduction()}>{prose ? <p>{prose}</p> : <Empty>{m.about_prose_empty()}</Empty>}</Card>
        <Stack gap="lg">
          <Card flush title={m.about_maintainers()}>
            <DataTable
              caption={m.about_maintainers()}
              showEmptyTable
              data={maintainers}
              columns={maintainerColumns}
              rowKey={(maintainer) => maintainer.name}
              empty={<Empty>{m.about_maintainers_empty()}</Empty>}
            />
          </Card>
          <Card flush title={m.about_toolchains()} footer={<Muted small>{m.about_toolchains_note()}</Muted>}>
            <DataTable
              caption={m.about_toolchains()}
              showEmptyTable
              data={toolchains}
              columns={toolchainColumns}
              rowKey={(toolchain) => toolchain.name}
              empty={<Empty>{m.about_toolchains_empty()}</Empty>}
            />
          </Card>
        </Stack>
      </Split>
    </>
  );
}

export default function About({ loaderData }: Route.ComponentProps) {
  return <AboutView prose={m.about_prose()} maintainers={maintainers} toolchains={loaderData.toolchains} />;
}
