import {
  type ColumnDef,
  columnVisibilityFeature,
  createSortedRowModel,
  type RowData,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { type ReactNode, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatNumber } from '~/lib/time';
import { m } from '~/paraglide/messages';
import * as css from './data-table.css';
import { grow } from './layout.css';
import { MenuOnDemand, SelectOnDemand } from './overlays/on-demand';

/**
 * The one table of the application. Every tabular view — problems,
 * submissions, scoreboards, users — is a `DataTable` given data and column
 * descriptions, so headers, density, alignment, sorting, empty states and
 * paging look and behave identically everywhere.
 *
 * TanStack Table provides the sorting and column-visibility logic; this file
 * is the only place that touches its API.
 */

/**
 * Text, or a message to call when the table renders. Columns are usually
 * defined once per module, before any request's language is known, so they
 * hold the message itself (`m.user_column`), not its text.
 */
export type Label = string | (() => string);
const text = (label: Label): string => (typeof label === 'function' ? label() : label);

export interface Column<T> {
  id: string;
  /** Text label; also used in the column menu. */
  header: Label;
  /** Rich header content when only the label is not enough. */
  headerNode?: ReactNode;
  cell: (row: T) => ReactNode;
  /** Numbers are right-aligned. */
  align?: 'left' | 'right' | 'center';
  /**
   * How the body cells set figures: `numeric` and `id` in digits of one width. Defaults to
   * `numeric` for a right-aligned column, otherwise `text`; a right-aligned
   * column of badges, buttons or links must say `text`.
   */
  kind?: 'text' | 'numeric' | 'id';
  /** Makes the column sortable by this value (client-side). */
  sortValue?: (row: T) => number | string;
  /** Sort descending on the first click (scores, counts). */
  descFirst?: boolean;
  /** Start hidden; the reader can show it from the column menu. */
  hidden?: boolean;
  /** Keep out of the column menu (identifying columns). */
  fixed?: boolean;
  /** Styles a box around the cell's content (a scoreboard tile, whose tint fills the cell). */
  cellClass?: (row: T) => string | undefined;
}

const features = tableFeatures({
  rowSortingFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

interface DataTableProps<T extends RowData> {
  data: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  /** Shown instead of the table when there are no rows. */
  empty: ReactNode;
  /** Keeps the headers visible and shows `empty` below them when there are no rows. */
  showEmptyTable?: boolean;
  /** Filters at the left of the toolbar. */
  toolbar?: ReactNode;
  columnMenu?: boolean;
  /** Usually a `<Pager>`. */
  footer?: ReactNode;
  /** Newer data is loading; the current rows stay visible but dimmed. */
  stale?: boolean;
  highlight?: (row: T) => boolean;
  caption?: string;
}

export function DataTable<T extends RowData>({
  data,
  columns,
  rowKey,
  empty,
  showEmptyTable = false,
  toolbar,
  columnMenu = false,
  footer,
  stale = false,
  highlight,
  caption,
}: DataTableProps<T>) {
  const byId = useMemo(() => new Map(columns.map((column) => [column.id, column])), [columns]);
  const columnOf = (id: string) => {
    const column = byId.get(id);
    if (!column) throw new Error(`DataTable: no column "${id}"`);
    return column;
  };
  const defs = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: text(column.header),
        accessorFn: (row: T) => column.sortValue?.(row) ?? null,
        enableSorting: column.sortValue !== undefined,
        sortDescFirst: column.descFirst ?? false,
        enableHiding: !column.fixed,
      })),
    [columns],
  );
  const initialVisibility = useMemo(
    () => Object.fromEntries(columns.filter((column) => column.hidden).map((column) => [column.id, false])),
    [columns],
  );

  const table = useTable({
    features,
    columns: defs,
    data,
    getRowId: (row) => String(rowKey(row)),
    initialState: { columnVisibility: initialVisibility },
  });

  const hideable = table.getAllLeafColumns().filter((column) => column.getCanHide());
  const rows = table.getRowModel().rows;

  return (
    <>
      {(toolbar || columnMenu) && (
        <div className={css.toolbar} data-table-toolbar>
          <div className={grow}>{toolbar}</div>
          {columnMenu && hideable.length > 0 && (
            <MenuOnDemand label={m.ui_columns()}>
              {({ MenuCheck, MenuLabel }) => (
                <>
                  <MenuLabel>{m.ui_show_columns()}</MenuLabel>
                  {hideable.map((column) => (
                    <MenuCheck
                      key={column.id}
                      checked={column.getIsVisible()}
                      onChange={(visible) => column.toggleVisibility(visible)}>
                      {text(byId.get(column.id)?.header ?? '')}
                    </MenuCheck>
                  ))}
                </>
              )}
            </MenuOnDemand>
          )}
        </div>
      )}

      {data.length === 0 && !showEmptyTable ? (
        empty
      ) : (
        <div className={css.scroller}>
          <table className={css.root} aria-busy={stale || undefined}>
            {caption && <caption hidden>{caption}</caption>}
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const column = columnOf(header.column.id);
                    const sorted = header.column.getIsSorted();
                    const label = column.headerNode ?? text(column.header);
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        className={`${css.headCell} ${css.align[column.align ?? 'left']}`}
                        aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}>
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            className={css.sortButton}
                            onClick={header.column.getToggleSortingHandler()}>
                            {label}
                            <span aria-hidden className={css.sortIcon[sorted ? 'active' : 'idle']}>
                              {sorted === 'asc' ? '▲' : sorted === 'desc' ? '▼' : '↕'}
                            </span>
                          </button>
                        ) : (
                          label
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className={stale ? css.stale : undefined}>
              {rows.map((row) => (
                <tr key={row.id} className={highlight?.(row.original) ? css.rowHighlight : css.row}>
                  {row.getVisibleCells().map((cell) => {
                    const column = columnOf(cell.column.id);
                    const kind = column.kind ?? (column.align === 'right' ? 'numeric' : 'text');
                    const chip = column.cellClass?.(row.original);
                    return (
                      <td key={cell.id} className={`${css.align[column.align ?? 'left']} ${css.kind[kind]}`}>
                        {chip ? <div className={chip}>{column.cell(row.original)}</div> : column.cell(row.original)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.length === 0 && showEmptyTable && empty}
      {footer}
    </>
  );
}

const PAGE_SIZES = ['20', '50', '100'] as const;

/**
 * Paging controls for server-paged tables. The page lives in the URL
 * (`?page=`, `?size=`), so a page can be linked, reloaded and navigated with
 * the browser's back button; the links work without JavaScript.
 */
export function Pager({
  page,
  pageSize,
  total,
  sizes = false,
}: {
  page: number;
  pageSize: number;
  total: number;
  sizes?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const to = (target: number) => {
    const next = new URLSearchParams(params);
    next.set('page', String(target));
    return `?${next}`;
  };
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);

  return (
    <nav aria-label={m.ui_pagination()} className={css.footer}>
      <span>
        {m.ui_rows_of({
          first: formatNumber(first),
          last: formatNumber(last),
          total: formatNumber(total),
        })}
      </span>
      <div className={css.footerEnd}>
        {sizes && (
          <SelectOnDemand
            size="sm"
            label={m.ui_rows_per_page()}
            value={String(pageSize) as (typeof PAGE_SIZES)[number]}
            options={PAGE_SIZES.map((size) => ({
              value: size,
              label: m.ui_per_page({ count: formatNumber(Number(size)) }),
            }))}
            onChange={(size) => {
              const next = new URLSearchParams(params);
              next.set('size', size);
              next.delete('page');
              setParams(next, { preventScrollReset: true });
            }}
          />
        )}
        <span className={css.pager}>
          {page > 1 ? (
            <Link className={css.pagerLink} to={to(page - 1)} rel="prev" preventScrollReset>
              {m.ui_previous()}
            </Link>
          ) : (
            <span className={css.pagerOff} aria-disabled="true">
              {m.ui_previous()}
            </span>
          )}
          <span>{m.ui_page_of({ page: formatNumber(page), pages: formatNumber(pages) })}</span>
          {page < pages ? (
            <Link className={css.pagerLink} to={to(page + 1)} rel="next" preventScrollReset>
              {m.ui_next()}
            </Link>
          ) : (
            <span className={css.pagerOff} aria-disabled="true">
              {m.ui_next()}
            </span>
          )}
        </span>
      </div>
    </nav>
  );
}
