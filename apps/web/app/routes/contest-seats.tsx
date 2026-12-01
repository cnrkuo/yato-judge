import { useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import { Link } from 'react-router';
import { api, load, seed } from '~/lib/api.server';
import { orpc } from '~/lib/orpc';
import { idParam } from '~/lib/params';
import { type Flag, type Grid, seatMap, type Tile } from '~/lib/seat-map';
import { ButtonLink, Card, Cluster, Empty, Muted, PageHeader, Stack, UserLink } from '~/ui';
import { seats } from '~/ui/classes';
import type { Route } from './+types/contest-seats';

export async function loader({ request, params }: Route.LoaderArgs) {
  const id = idParam(params.id);
  const [contest, map] = await Promise.all([
    load(request, (o) => api.contest.get({ id }, o)),
    load(request, (o) => api.contest.seats({ id }, o)),
  ]);
  return {
    id,
    title: contest.title,
    dehydrated: seed([[orpc.contest.seats.queryKey({ input: { id } }), map]]),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: loaderData ? `Seat map: ${loaderData.title}` : 'Seat map' },
];

/** `.27` in a network of up to 256 addresses, as the lab numbers its machines; `#300` beyond. */
const hostLabel = (grid: Grid, host: number) =>
  /\.\d+\/(2[4-9]|3[0-2])$/.test(grid.network) ? `.${host}` : `#${host}`;

function SeatTile({ grid, tile }: { grid: Grid; tile: Tile }) {
  const flagged = tile.shared || tile.accounts.some((a) => a.movedFrom !== null || !a.registered);
  const kind = flagged ? seats.tile.flagged : tile.accounts.length > 0 ? seats.tile.taken : seats.tile.empty;
  return (
    <div className={kind}>
      <span className={seats.host}>{hostLabel(grid, tile.host)}</span>
      {tile.accounts.map((account) => (
        <Fragment key={account.user.id}>
          <span className={account.dimmed ? seats.dimmed : seats.account} title={account.nickname ?? undefined}>
            <UserLink user={account.user} />
          </span>
          {account.movedFrom !== null && (
            <span className={seats.note}>moved from {hostLabel(grid, account.movedFrom)}</span>
          )}
          {!account.registered && <span className={seats.note}>not registered</span>}
        </Fragment>
      ))}
      {tile.left.map((gone) => (
        <span key={gone.user.id} className={seats.note}>
          {gone.user.username} → {gone.to}
        </span>
      ))}
    </div>
  );
}

function FlagLine({ flag }: { flag: Flag }) {
  switch (flag.kind) {
    case 'moved':
      return (
        <>
          <UserLink user={flag.user} /> moved from host {flag.from} to {flag.to}
        </>
      );
    case 'shared':
      return (
        <>
          {flag.users.map((user, index) => (
            <Fragment key={user.id}>
              {index > 0 && ', '}
              <UserLink user={user} />
            </Fragment>
          ))}{' '}
          on one machine, {flag.address}
        </>
      );
    case 'two-machines':
      return (
        <>
          <UserLink user={flag.user} /> on two machines: {flag.addresses.join(', ')}
        </>
      );
    case 'unregistered':
      return (
        <>
          <UserLink user={flag.user} /> is not registered, on {flag.address}
        </>
      );
  }
}

export default function ContestSeats({ loaderData }: Route.ComponentProps) {
  const { id, title } = loaderData;
  const { data } = useQuery({
    ...orpc.contest.seats.queryOptions({ input: { id } }),
    // While the exam runs, follow who sits where.
    refetchInterval: (query) => (query.state.data?.running ? 10_000 : false),
  });
  if (!data) return null;
  const map = seatMap(data);

  return (
    <>
      <PageHeader
        title="Seat map"
        meta={
          <Cluster>
            <Link to={`/contests/${id}`}>{title}</Link>
            <span>
              {map.seen} of {map.total} participants seen in the lab
            </span>
            {data.running && <span>updates automatically</span>}
          </Cluster>
        }
        actions={<ButtonLink to={`/contests/${id}/edit`}>Participants and host numbers</ButtonLink>}
      />
      <Stack gap="lg">
        {map.grids.length === 0 && <Empty>This contest has no lab addresses.</Empty>}
        {map.flags.length > 0 && (
          <Card title="Look at">
            <Stack gap="xs">
              {map.flags.map((flag) => (
                <div key={`${flag.kind}-${'user' in flag ? flag.user.id : flag.address}`}>
                  <FlagLine flag={flag} />
                </div>
              ))}
            </Stack>
          </Card>
        )}
        {map.grids.map((grid) => (
          <Card flush key={grid.network} title={`Lab ${grid.network}`}>
            {grid.tiles.length === 0 ? (
              <Empty>Nobody has been seen in this network yet.</Empty>
            ) : (
              <div className={seats.scroller}>
                <div className={seats.grid}>
                  {grid.tiles.map((tile) => (
                    <SeatTile key={tile.host} grid={grid} tile={tile} />
                  ))}
                </div>
              </div>
            )}
          </Card>
        ))}
        {map.unseen.length > 0 && (
          <Card title="Not seen in the lab">
            <Cluster gap="sm">
              {map.unseen.map((user) => (
                <UserLink key={user.id} user={user} />
              ))}
            </Cluster>
          </Card>
        )}
        <Muted small>
          A student&apos;s seat is the machine they first used during the exam; it decides their problem variants.
          Accounts not seen for two minutes are dimmed.
        </Muted>
      </Stack>
    </>
  );
}
