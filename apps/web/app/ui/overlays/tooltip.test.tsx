// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate, useSearchParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { rulesOf } from '~/testing/styles';
import { Tip } from './tooltip';
import * as css from './tooltip.css';

/** Moves to another page as the browser's Back button does: without a click on this one. */
let leave: () => Promise<void>;

/** Two explained labels, and something without an explanation. The labels are gone once `leave` has run. */
function Page() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  leave = async () => navigate('/?done');
  if (params.has('done')) return <p>Done</p>;
  return (
    <>
      <Tip label="Wrong Answer">
        <a href="#wa">
          <strong>WA</strong> <span>33</span>
        </a>
      </Tip>
      <Tip label="Accepted">
        <a href="#ac">AC</a>
      </Tip>
      <button type="button">Elsewhere</button>
    </>
  );
}

/** What the open tip says; `null` while none is open. */
const tip = () => screen.queryByRole('tooltip')?.textContent ?? null;
const link = (name: RegExp) => screen.getByRole('link', { name });
const point = (at: Element, pointerType = 'mouse') => fireEvent.pointerOver(at, { pointerType });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** jsdom has no layout: puts a label, 20 pixels tall, this far below the top of the window. */
const placeAt = (label: Element, top: number) => {
  label.getBoundingClientRect = () => ({ left: 100, top, bottom: top + 20, width: 40 }) as DOMRect;
};
/** How far the open tip, which jsdom takes to be 0 pixels tall, is below the top of the window. */
const tipTop = () => screen.getByRole('tooltip').style.translate.split(' ')[1];

describe('Tip', () => {
  beforeEach(async () => {
    await renderPage(Page);
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('opens once the pointer has rested on its label', () => {
    point(link(/WA/));
    wait(199);
    const early = tip();
    wait(1);
    expect([early, tip()]).toEqual([null, 'Wrong Answer']);
  });

  it('counts moving inside the label as resting on it', () => {
    point(screen.getByText('WA'));
    wait(150);
    point(screen.getByText('33'));
    wait(50);
    expect(tip()).toBe('Wrong Answer');
  });

  it('never opens for a pointer that only passes by', () => {
    point(link(/WA/));
    wait(100);
    point(screen.getByRole('button'));
    wait(1000);
    expect(tip()).toBeNull();
  });

  it('closes soon after the pointer leaves, however it moves on', () => {
    point(link(/WA/));
    wait(200);
    point(screen.getByRole('button'));
    wait(60);
    point(screen.getByTestId('page'));
    const still = tip();
    wait(40);
    expect([still, tip()]).toEqual(['Wrong Answer', null]);
  });

  it('stays while the pointer is on the tip itself, so its text can be read and selected', () => {
    point(link(/WA/));
    wait(200);
    point(screen.getByTestId('page'));
    wait(50);
    point(screen.getByRole('tooltip'));
    wait(1000);
    expect(tip()).toBe('Wrong Answer');
  });

  it('opens the next one at once while one is open or has just closed', () => {
    point(link(/WA/));
    wait(200);
    point(link(/AC/));
    wait(0);
    const second = tip();
    point(screen.getByRole('button'));
    wait(300);
    point(link(/WA/));
    wait(0);
    expect([second, tip()]).toEqual(['Accepted', 'Wrong Answer']);
  });

  it('opens at once for the keyboard, closes when the focus moves on', () => {
    act(() => link(/WA/).focus());
    const focused = tip();
    act(() => screen.getByRole('button').focus());
    expect([focused, tip()]).toEqual(['Wrong Answer', null]);
  });

  it('describes its label to screen readers while it is open', () => {
    const describedBy = () => document.getElementById(link(/WA/).getAttribute('aria-describedby') ?? '')?.textContent;
    const before = describedBy();
    act(() => link(/WA/).focus());
    const open = describedBy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect([before, open, describedBy()]).toEqual([undefined, 'Wrong Answer', undefined]);
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['a click', () => fireEvent.click(link(/AC/))],
  ])('closes on %s', (_name, close) => {
    act(() => link(/AC/).focus());
    const open = tip();
    close();
    expect([open, tip()]).toEqual(['Accepted', null]);
  });

  it.each([
    ['above its label', 300, '294px'],
    ['below it where there is no room above', 5, '31px'],
  ])('opens %s', (_place, top, expected) => {
    placeAt(link(/WA/), top);
    act(() => link(/WA/).focus());
    expect(tipTop()).toBe(expected);
  });

  it('follows its label when something scrolls', () => {
    placeAt(link(/WA/), 300);
    act(() => link(/WA/).focus());
    placeAt(link(/WA/), 200);
    fireEvent.scroll(screen.getByTestId('page'));
    expect(tipTop()).toBe('194px');
  });

  it('does not open for a finger, which would cover it', () => {
    point(link(/WA/), 'touch');
    wait(1000);
    expect(tip()).toBeNull();
  });

  it('goes with its label when the page changes', async () => {
    point(link(/WA/));
    wait(200);
    const open = tip();
    vi.useRealTimers();
    await act(leave);
    await screen.findByText('Done');
    expect([open, tip()]).toEqual(['Wrong Answer', null]);
  });
});

describe('Tip markup', () => {
  it('adds one attribute to its label and nothing around it', async () => {
    await renderPage(() => (
      <Tip label="Accepted">
        <span>AC</span>
      </Tip>
    ));
    expect(screen.getByText('AC').outerHTML).toBe('<span data-tip="Accepted">AC</span>');
  });

  it('keeps the pointer events of what it explains', async () => {
    const pressed = vi.fn();
    await renderPage(() => (
      <Tip label="More">
        <button type="button" onClick={pressed}>
          …
        </button>
      </Tip>
    ));
    await userEvent.click(screen.getByRole('button'));
    expect(pressed).toHaveBeenCalledOnce();
  });
});

describe('the tip itself', () => {
  it('is dark on a light page and light on a dark one', () => {
    expect(rulesOf(css.tooltip)[0]?.style.backgroundColor).toBe('var(--oj-strong)');
  });
});
