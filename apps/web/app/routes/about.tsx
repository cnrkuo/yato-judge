import type { Toolchain } from '@yato/contract';
import { Markdown } from '~/components/markdown';
import { api, load } from '~/lib/api.server';
import { renderMarkdown, sampleLabels } from '~/lib/markdown.server';
import { m } from '~/paraglide/messages';
import { getLocale } from '~/paraglide/runtime';
import { Card, Empty, Muted, PageHeader, Split } from '~/ui';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/about';

export const meta: Route.MetaFunction = () => [{ title: m.about_title() }];

export async function loader({ request }: Route.LoaderArgs) {
  const [toolchains, introductions] = await Promise.all([
    load(request, (options) => api.about.toolchains(undefined, options)),
    load(request, (options) => api.about.introduction(undefined, options)),
  ]);
  const source = introductions[getLocale()] ?? '';
  return {
    toolchains,
    prose: source ? await renderMarkdown(source, { sampleLabels: sampleLabels() }) : null,
  };
}

const toolchainColumns: Column<Toolchain>[] = [
  { id: 'name', header: () => m.about_column_toolchain(), cell: (toolchain) => toolchain.name },
  { id: 'version', header: () => m.about_column_version(), cell: (toolchain) => toolchain.version },
  { id: 'standard', header: () => m.about_column_standard(), cell: (toolchain) => toolchain.standard },
];

interface AboutViewProps {
  prose: string | null;
  toolchains: Toolchain[];
}

export function AboutView({ prose, toolchains }: AboutViewProps) {
  return (
    <>
      <PageHeader title={m.about_title()} />
      <Split aside="wide">
        <Card title={m.about_introduction()}>
          {prose ? <Markdown html={prose} /> : <Empty>{m.about_prose_empty()}</Empty>}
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
      </Split>
    </>
  );
}

export default function About({ loaderData }: Route.ComponentProps) {
  return <AboutView prose={loaderData.prose} toolchains={loaderData.toolchains} />;
}
