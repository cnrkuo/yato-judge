// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '~/testing/render';
import { Slider } from './index';

const slider = (onChange: (value: number) => void = () => {}) =>
  renderPage(() => (
    <Slider label="Replay" value={30} min={0} max={120} step={10} valueText="0:30" onChange={onChange} />
  ));

describe('Slider', () => {
  it('Slider_Moved_ReportsTheNewValueAsANumber', async () => {
    const onChange = vi.fn();
    await slider(onChange);
    fireEvent.change(screen.getByRole('slider', { name: /Replay/ }), { target: { value: '90' } });
    expect(onChange).toHaveBeenCalledWith(90);
  });

  it('Slider_ForAssistiveTechnology_ReadsAsItsValueText', async () => {
    await slider();
    expect(screen.getByRole('slider', { name: /Replay/ }).getAttribute('aria-valuetext')).toBe('0:30');
  });
});
