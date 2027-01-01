/**
 * The UI kit. Pages are composed from these components and write no class
 * names of their own; the UnoCSS utilities behind them live in classes.ts.
 */
import { ContestPhase, VERDICT_SHORT, Verdict } from '@yato/contract';
import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link, useRouteLoaderData } from 'react-router';
import { verdictLabel } from '~/lib/labels';
import { userPath } from '~/lib/params';
import { formatDateTime, formatDateTimeMinutes, formatOffset } from '~/lib/time';
import { m } from '~/paraglide/messages';
import type { loader as rootLoader } from '~/root';
import { type ButtonVariant, css, overlay, type Tone, type VerdictKind } from './classes';
import * as layout from './layout.css';
import { Tip } from './overlays/tooltip';

export type { Tone };
export { css };

interface BoxProps {
  children: ReactNode;
  className?: string;
}
const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

// ----------------------------------------------------------------- layout

/** Children stacked vertically with one consistent gap. */
export function Stack({ gap = 'md', children, className }: BoxProps & { gap?: keyof typeof layout.gap }) {
  return <div className={cx(layout.stack, layout.gap[gap], className)}>{children}</div>;
}

/** A row of things that wraps: buttons, filters, facts. */
export function Cluster({
  gap = 'sm',
  align = 'center',
  justify = 'start',
  children,
  className,
}: BoxProps & {
  gap?: keyof typeof layout.gap;
  align?: keyof typeof layout.align;
  justify?: keyof typeof layout.justify;
}) {
  const names = [layout.cluster, layout.gap[gap], layout.align[align], layout.justify[justify]];
  return <div className={cx(...names, className)}>{children}</div>;
}

/** Equal columns that stack into one column on small screens. */
export function Grid({ columns = 2, children }: BoxProps & { columns?: keyof typeof layout.grid }) {
  return <div className={layout.grid[columns]}>{children}</div>;
}

/** Main content with a sidebar. Pass exactly two children. */
export function Split({ aside = 'narrow', children }: BoxProps & { aside?: keyof typeof layout.split }) {
  return <div className={layout.split[aside]}>{children}</div>;
}

/** Narrow centred column: `form` for sign-in sized forms, `page` for editors. */
export function Measure({ size, children }: BoxProps & { size: 'form' | 'page' }) {
  return <div className={layout.measure[size]}>{children}</div>;
}

// ------------------------------------------------------------- page, card

/**
 * `tight`: less space below, for a header beside an image (a profile's avatar).
 * `tabs`: a page's sub-views, shown under the header.
 */
export function PageHeader({
  title,
  meta,
  actions,
  tabs,
  tight = false,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  tight?: boolean;
}) {
  return (
    <div className={tight ? css.pageHeaderTight : css.pageHeader}>
      <header className={css.pageHeaderRow}>
        <div className={css.pageHeaderText}>
          <h1 className={css.pageTitle}>{title}</h1>
          {meta && <div className={css.pageMeta}>{meta}</div>}
        </div>
        {actions && <Cluster>{actions}</Cluster>}
      </header>
      {tabs && <div className={css.pageHeaderTabs}>{tabs}</div>}
    </div>
  );
}

/** A card of rows, each a setting: see `SettingRow`. */
export function SettingsList({ children }: { children: ReactNode }) {
  return <ul className={css.settingsList}>{children}</ul>;
}

/**
 * One setting: its title and description at the left, its control at the right.
 * `descriptionId` lets the control point its `aria-describedby` at the description.
 */
export function SettingRow({
  title,
  description,
  descriptionId,
  control,
}: {
  title: ReactNode;
  description?: ReactNode;
  descriptionId?: string;
  control: ReactNode;
}) {
  return (
    <li className={css.settingRow}>
      <div className={css.settingText}>
        <div className={css.settingTitle}>{title}</div>
        {description && (
          <div id={descriptionId} className={css.settingDescription}>
            {description}
          </div>
        )}
      </div>
      <div className={css.settingControl}>{control}</div>
    </li>
  );
}

/**
 * A form's actions, bottom-left, primary first. `sticky` keeps them at the
 * card's bottom edge while a long form scrolls; put it inside the card's body.
 * `end` goes at the right from 768px (the problem page's Submit, after the
 * language and Load from file), and after the rest below that.
 */
export function FormFooter({
  sticky = false,
  end,
  children,
}: {
  sticky?: boolean;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={sticky ? css.formFooterSticky : css.formFooter}>
      {children}
      {end && <div className={css.formFooterEnd}>{end}</div>}
    </div>
  );
}

/**
 * A panel, its title a label strip. `flush` drops the body padding so a table
 * or list can run edge to edge; use `<CardBody>` inside a flush card for padded parts.
 */
export function Card({
  title,
  actions,
  footer,
  flush = false,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={flush ? css.cardFlush : css.card}>
      {(title || actions) && (
        <div className={css.cardHeader}>
          <Cluster justify="between">
            <h2 className={css.cardTitle}>{title}</h2>
            {actions}
          </Cluster>
        </div>
      )}
      {flush ? children : <div className={css.cardBody}>{children}</div>}
      {footer && <div className={css.cardFooter}>{footer}</div>}
    </section>
  );
}

/** A native `<details>`, closed until opened: `summary` on the left of its line, `aside` on the right. */
export function Disclosure({
  summary,
  aside,
  children,
}: {
  summary: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className={css.disclosure}>
      <summary className={css.disclosureSummary}>
        <span>{summary}</span>
        {aside}
      </summary>
      <div className={css.disclosureBody}>{children}</div>
    </details>
  );
}

/** A line like a `Disclosure`'s, for an item with nothing to open. */
export function DisclosureRow({ name, aside }: { name: ReactNode; aside?: ReactNode }) {
  return (
    <div className={css.disclosureRow}>
      <span>{name}</span>
      {aside}
    </div>
  );
}

export function CardBody({ children, divided = false }: { children: ReactNode; divided?: boolean }) {
  return <div className={divided ? css.cardSection : css.cardBody}>{children}</div>;
}

// ---------------------------------------------------------------- buttons

interface ButtonStyle {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  block?: boolean;
}

/**
 * One primary button per view at most; every other button is `secondary`.
 * `busy` shows a spinner and blocks repeated clicks.
 */
export function Button({
  variant,
  size,
  block,
  busy,
  className,
  children,
  ...props
}: ButtonStyle & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cx(css.button({ variant, size, block }), className)}
      aria-busy={busy || undefined}
      disabled={props.disabled || busy}>
      {busy && <span className={css.spinner} aria-hidden />} {children}
    </button>
  );
}

export function ButtonLink({
  variant = 'secondary',
  size,
  block,
  ...props
}: ButtonStyle & ComponentProps<typeof Link>) {
  return <Link {...props} role="button" className={css.button({ variant, size, block })} />;
}

/**
 * A link that sits in a row of md controls, such as a toolbar's Clear: it
 * goes to another page, so it is not a button, but lines up with them.
 */
export function ControlLink(props: Omit<ComponentProps<typeof Link>, 'className'>) {
  return <Link {...props} className={css.controlLink} />;
}

// ------------------------------------------------------------------ forms

/** Gives a native form element the kit's input or select look. */
function control(element: ReactNode): ReactNode {
  if (!isValidElement(element) || typeof element.type !== 'string') return element;
  const { type, props } = element as ReactElement<{ className?: string; type?: string }>;
  if (type !== 'input' && type !== 'select' && type !== 'textarea') return element;
  if (props.type === 'checkbox' || props.type === 'radio' || props.type === 'hidden') return element;
  const base = type === 'select' ? css.select : type === 'textarea' ? css.textarea : css.input;
  return cloneElement(element as ReactElement<{ className?: string }>, { className: cx(base, props.className) });
}

/**
 * Label above, control, optional hint below — the only form-row shape.
 * Put a native `<input>`, `<select>` or `<textarea>` inside; it takes the
 * input look automatically.
 */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is `children`, wrapped by control().
    <label className={css.field}>
      <span className={css.fieldLabel}>{label}</span>
      {control(children)}
      {hint && <span className={css.fieldHint}>{hint}</span>}
    </label>
  );
}

/** A native form control outside a `<Field>` (search boxes, inline selects). */
export function Control({ children }: { children: ReactElement }) {
  return <>{control(children)}</>;
}

/**
 * A range slider under its label, with the value it stands for shown at the
 * label's far end and read out as `valueText` (a time, not a raw number).
 */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  valueText,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  valueText: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className={css.field}>
      <span className={css.sliderLabel}>
        <span>{label}</span>
        <span className={css.sliderValue}>{valueText}</span>
      </span>
      <input
        type="range"
        className={css.slider}
        value={value}
        min={min}
        max={max}
        step={step}
        aria-valuetext={valueText}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}

/**
 * Several checkboxes (`<CheckField>`s) under one label. A `<Field>` is a
 * `<label>` and holds exactly one control, so a group is a fieldset.
 */
export function CheckGroup({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <Fieldset label={label} hint={hint}>
      {children}
    </Fieldset>
  );
}

/** Several controls under one label: a `<Field>` that holds more than one. */
export function Fieldset({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className={css.field}>
      <legend className={css.groupLabel}>{label}</legend>
      {children}
      {hint && <span className={css.fieldHint}>{hint}</span>}
    </fieldset>
  );
}

/** A checkbox with a short label; `hint` holds any longer explanation, in smaller text below it. */
export function CheckField({
  label,
  hint,
  ...props
}: { label: ReactNode; hint?: ReactNode } & ComponentProps<'input'>) {
  return (
    <label className={css.check}>
      <input type="checkbox" className={css.checkInput} {...props} />
      <span className={css.checkLabel}>
        {label}
        {hint && <span className={css.fieldHint}>{hint}</span>}
      </span>
    </label>
  );
}

/** An on/off switch: a checkbox drawn as a switch. */
export function Switch({ label, ...props }: { label: ReactNode } & ComponentProps<'input'>) {
  return (
    <label className={css.switch}>
      <input
        type="checkbox"
        role="switch"
        aria-checked={Boolean(props.checked ?? props.defaultChecked)}
        className={css.switchInput}
        {...props}
      />
      <span className={css.checkLabel}>{label}</span>
    </label>
  );
}

/**
 * Errors come from the API, the validator and the forms, not all of them
 * punctuated; in an alert each reads as a sentence, ending with a full stop.
 */
const sentence = (text: string) => (text === '' || /[.!?:]$/.test(text) ? text : `${text}.`);

/** Feedback from an action: an error, or a confirmation. */
export function Notice({ result }: { result?: { ok: boolean; error?: string; message?: string } | null }) {
  if (!result) return null;
  if (!result.ok) {
    return (
      <div role="alert" className={css.alert.danger}>
        {sentence(result.error ?? '')}
      </div>
    );
  }
  if (!result.message) return null;
  return <output className={css.alert.success}>{result.message}</output>;
}

/** Standing information about the page's state (not the result of an action). */
export function Callout({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return <output className={css.alert[tone]}>{children}</output>;
}

// ------------------------------------------------------------ data display

export function Badge({
  tone = 'neutral',
  active = false,
  children,
}: {
  tone?: Tone;
  active?: boolean;
  children: ReactNode;
}) {
  return <span className={active ? css.badgeActive : css.badge[tone]}>{children}</span>;
}

/** Every verdict belongs to one kind, and so has one colour, everywhere it appears. */
const VERDICT_KIND: Record<Verdict, VerdictKind> = {
  [Verdict.AC]: 'accepted',
  [Verdict.PE]: 'presentation',
  [Verdict.WA]: 'wrong',
  [Verdict.TLE]: 'limit',
  [Verdict.MLE]: 'limit',
  [Verdict.OLE]: 'output',
  [Verdict.RE]: 'runtime',
  [Verdict.CE]: 'compile',
  [Verdict.RF]: 'restricted',
  [Verdict.Q]: 'neutral',
  [Verdict.JUDGING]: 'neutral',
  [Verdict.JE]: 'neutral',
  [Verdict.SE]: 'neutral',
};

export const verdictKind = (verdict: Verdict): VerdictKind => VERDICT_KIND[verdict];

/**
 * A verdict in its colour: the short code ("MLE") with the name as a
 * tooltip, or with `long` the name ("Memory Limit Exceeded"), which wraps
 * where it does not fit, but not inside a table cell (the table scrolls
 * instead) — except on narrow screens, which get the code.
 */
export function VerdictBadge({ verdict, long = false }: { verdict: Verdict; long?: boolean }) {
  const tone = cx(css.verdictText[verdictKind(verdict)], css.nowrap);
  const short = (
    <Tip label={verdictLabel(verdict)}>
      <span className={long ? cx(tone, css.mono, layout.narrowOnly) : cx(tone, css.mono)}>
        {VERDICT_SHORT[verdict]}
      </span>
    </Tip>
  );
  if (!long) return short;
  // The name may wrap outside a table; a table cell's nowrap is inherited, so there it scrolls.
  return (
    <>
      <span className={cx(css.verdictText[verdictKind(verdict)], layout.wideOnly)}>{verdictLabel(verdict)}</span>
      {short}
    </>
  );
}

export function PhaseBadge({ phase }: { phase: ContestPhase }) {
  if (phase === ContestPhase.RUNNING) return <Badge tone="success">{m.ui_phase_running()}</Badge>;
  if (phase === ContestPhase.PREPARING) return <Badge tone="info">{m.ui_phase_upcoming()}</Badge>;
  return <Badge>{m.ui_phase_ended()}</Badge>;
}

/** A label and value; `mono` sets a quantity or ID in digits of one width. */
export type Fact = [label: string, value: ReactNode, style?: { mono?: boolean }];

/** A row of headline numbers. */
export function Stats({ items }: { items: Fact[] }) {
  return (
    <Grid columns="tiles">
      {items.map(([label, value, style]) => (
        <div key={label} className={css.stat}>
          <div className={css.statLabel}>{label}</div>
          <p className={cx(css.statValue, style?.mono && css.mono)}>{value}</p>
        </div>
      ))}
    </Grid>
  );
}

/** Facts as label and value, one per row: the content of a "Details" card. */
export function Details({ items }: { items: Fact[] }) {
  return (
    <dl className={css.details}>
      {items.map(([label, value, style]) => (
        <div key={label} className={css.detailsRow}>
          <dt className={css.detailsLabel}>{label}</dt>
          <dd className={cx(css.detailsValue, style?.mono && css.mono)}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={css.empty}>{children}</p>;
}

export function Muted({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return <span className={cx(css.muted, small && css.small)}>{children}</span>;
}

// ------------------------------------------------------------ app helpers

export function useRoot() {
  const data = useRouteLoaderData<typeof rootLoader>('root');
  if (!data) throw new Error('useRoot() is only available below the root route');
  return data;
}

export function UserLink({ user }: { user: { id: number; username: string } }) {
  return <Link to={userPath(user.username)}>{user.username}</Link>;
}

/** `minute` leaves out the seconds, for schedules. */
export function Time({ value, precision = 'second' }: { value: string; precision?: 'second' | 'minute' }) {
  const { timeZone } = useRoot();
  const offset = formatOffset(value, timeZone);
  return (
    <time dateTime={value} title={`${timeZone} (${offset})`} className={css.nowrap}>
      {precision === 'minute' ? formatDateTimeMinutes(value, timeZone) : formatDateTime(value, timeZone)}
    </time>
  );
}

/** Tabs that are links to other pages: the current one is marked, the rest navigate, `newTab` in a new browser tab. */
export function LinkTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { to: string; label: ReactNode; current: boolean; title?: string; newTab?: boolean }[];
}) {
  return (
    <nav aria-label={label} className={overlay.linkTabs}>
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          title={tab.title}
          {...(tab.newTab && { target: '_blank', rel: 'noreferrer' })}
          aria-current={tab.current ? 'page' : undefined}
          data-active={tab.current ? '' : undefined}
          className={overlay.tab}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
