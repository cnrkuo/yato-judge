// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { VERDICT_SHORT, Verdict } from '@yato/contract';
import { describe, expect, it } from 'vitest';
import { verdictLabel } from '~/lib/labels';
import { renderPage } from '~/testing/render';
import { Badge, Details, Stats, Time, VerdictBadge } from './index';
import * as text from './text.css';
import * as tone from './tone.css';

const mono = text.mono.split(' ');

describe('facts', () => {
  it('sets a Stats value marked mono in the mono face', async () => {
    await renderPage(() => <Stats items={[['Score', '100', { mono: true }]]} />);
    expect(mono.every((name) => screen.getByText('100').classList.contains(name))).toBe(true);
  });

  it('leaves an unmarked Stats value in the sans face', async () => {
    await renderPage(() => <Stats items={[['Language', 'C']]} />);
    expect(mono.some((name) => screen.getByText('C').classList.contains(name))).toBe(false);
  });

  it('sets a Details value marked mono in the mono face', async () => {
    await renderPage(() => <Details items={[['Time limit', '1,000 ms', { mono: true }]]} />);
    expect(mono.every((name) => screen.getByText('1,000 ms').classList.contains(name))).toBe(true);
  });

  it('lets a Time in running text take the surrounding face', async () => {
    const { container } = await renderPage(() => (
      <p>
        joined <Time value="2026-01-01T00:00:00Z" />
      </p>
    ));
    expect(mono.some((name) => container.querySelector('time')?.classList.contains(name))).toBe(false);
  });

  it("sets a verdict's short code in mono", async () => {
    await renderPage(() => <VerdictBadge verdict={Verdict.MLE} />);
    expect(mono.every((name) => screen.getByText(VERDICT_SHORT[Verdict.MLE]).classList.contains(name))).toBe(true);
  });

  it("leaves a verdict's long name in the sans face", async () => {
    await renderPage(() => <VerdictBadge verdict={Verdict.MLE} long />);
    expect(mono.some((name) => screen.getByText(verdictLabel(Verdict.MLE)).classList.contains(name))).toBe(false);
  });

  it('gives an active Badge the ink style whatever its tone', async () => {
    await renderPage(() => (
      <Badge tone="success" active>
        AC
      </Badge>
    ));
    expect(screen.getByText('AC').className).toBe(tone.badgeActive);
  });
});
