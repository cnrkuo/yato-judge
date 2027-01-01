// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { rulesOf } from '~/testing/styles';
import * as form from './form.css';

const styleOf = (...classes: string[]) => {
  const element = document.createElement('div');
  element.className = classes.join(' ');
  document.body.append(element);
  return getComputedStyle(element);
};

describe('form controls', () => {
  it('a textarea grows with its rows', () => {
    expect(styleOf(form.textarea).height).toBe('auto');
  });

  it.each([
    ['select', form.select],
    ['input', form.input],
  ])('a %s set to fit its content is no longer as wide as its field', (_, field) => {
    expect([styleOf(field).width, styleOf(field, form.inputWidth.auto).width]).toEqual(['100%', 'auto']);
  });

  it('a field for code has smaller text, in the monospace face', () => {
    const style = styleOf(form.textarea, form.monoInput);
    expect([style.fontSize, style.fontFamily]).toEqual(['14px', expect.stringContaining('mono')]);
  });

  it.each([
    ['input', form.input],
    ['select', form.select],
    ['textarea', form.textarea],
  ])('a focused %s has a border in the colour of the focus ring', (_, field) => {
    const focused = rulesOf(field).filter(({ selector }) => selector.endsWith(':focus'));
    expect(focused.map(({ style }) => style.borderColor)).toEqual(['var(--oj-ring)']);
  });
});
