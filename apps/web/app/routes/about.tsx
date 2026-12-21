import { type AboutMachine, LANGUAGE_FAMILIES, type Language, VARIANT_NAME } from '@yato/contract';
import { Markdown } from '~/components/markdown';
import { type Maintainer, maintainers } from '~/lib/about-content';
import { api, load } from '~/lib/api.server';
import { renderMarkdown, sampleLabels } from '~/lib/markdown.server';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import { getLocale } from '~/paraglide/runtime';
import { Badge, Card, Cluster, Disclosure, DisclosureRow, Empty, Muted, PageHeader, Split, Stack, Time } from '~/ui';
import { type Column, DataTable } from '~/ui/data-table';
import type { Route } from './+types/about';

export const meta: Route.MetaFunction = () => [{ title: m.about_title() }];

export async function loader({ request }: Route.LoaderArgs) {
  const [machines, introductions] = await Promise.all([
    load(request, (options) => api.about.machines(undefined, options)),
    load(request, (options) => api.about.introduction(undefined, options)),
  ]);
  const source = introductions[getLocale()] ?? '';
  return {
    machines,
    prose: source ? await renderMarkdown(source, { sampleLabels: sampleLabels() }) : null,
  };
}

/** `text`, linking to `href` in a new tab when there is one. */
function MaybeLink({ text, href }: { text: string; href: string | undefined }) {
  if (!href) return text;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {text}
    </a>
  );
}

const maintainerColumns: Column<Maintainer>[] = [
  {
    id: 'name',
    header: () => m.about_column_name(),
    cell: (maintainer) => <MaybeLink text={maintainer.name} href={maintainer.website} />,
  },
  { id: 'role', header: () => m.about_column_role(), cell: (maintainer) => maintainer.role },
  {
    id: 'affiliation',
    header: () => m.about_column_affiliation(),
    cell: (maintainer) => <MaybeLink text={maintainer.affiliation} href={maintainer.affiliationWebsite} />,
  },
];

/** The command for display only: arguments containing whitespace are wrapped in single quotes, nothing else is escaped. */
const commandLine = (argv: readonly string[]) => argv.map((arg) => (/\s/.test(arg) ? `'${arg}'` : arg)).join(' ');

type MachineVariant = AboutMachine['variants'][number];

function VariantRow({ variant }: { variant: MachineVariant }) {
  const name = VARIANT_NAME[variant.language];
  const aside = variant.toolchain ? (
    <Muted>{variant.version ? `${variant.toolchain} ${variant.version}` : variant.toolchain}</Muted>
  ) : undefined;
  if (variant.compile) {
    return (
      <Disclosure summary={name} aside={aside}>
        {commandLine(variant.compile)}
      </Disclosure>
    );
  }
  return <DisclosureRow name={name} aside={aside} />;
}

function MachineCard({ machine }: { machine: AboutMachine }) {
  const groups = LANGUAGE_FAMILIES.map((family) => ({
    family,
    variants: machine.variants.filter((variant) => (family.variants as readonly Language[]).includes(variant.language)),
  })).filter((group) => group.variants.length > 0);
  return (
    <Card
      title={machine.name}
      actions={
        machine.online ? (
          <Badge tone="success">{m.about_machine_online()}</Badge>
        ) : (
          <Cluster>
            <Badge>{m.about_machine_offline()}</Badge>
            <Muted small>
              {rich((inputs) => m.about_machine_last_seen(inputs), { time: <Time value={machine.lastSeenAt} /> })}
            </Muted>
          </Cluster>
        )
      }>
      <Stack>
        {groups.map(({ family, variants }) => (
          <Stack key={family.id} gap="xs">
            <h3>{family.name}</h3>
            {variants.map((variant) => (
              <VariantRow key={variant.language} variant={variant} />
            ))}
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}

interface AboutViewProps {
  prose: string | null;
  maintainers: Maintainer[];
  machines: AboutMachine[];
}

export function AboutView({ prose, maintainers, machines }: AboutViewProps) {
  return (
    <>
      <PageHeader title={m.about_title()} />
      <Split aside="half">
        <Stack gap="lg">
          <Card title={m.about_introduction()}>
            {prose ? <Markdown html={prose} /> : <Empty>{m.about_prose_empty()}</Empty>}
          </Card>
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
        </Stack>
        <Stack gap="lg">
          {machines.length === 0 ? (
            <Card>
              <Empty>{m.about_machines_empty()}</Empty>
            </Card>
          ) : (
            machines.map((machine) => <MachineCard key={machine.name} machine={machine} />)
          )}
        </Stack>
      </Split>
    </>
  );
}

export default function About({ loaderData }: Route.ComponentProps) {
  return <AboutView prose={loaderData.prose} maintainers={maintainers} machines={loaderData.machines} />;
}
