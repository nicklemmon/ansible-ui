import { afterEach, describe, expect, it } from 'vitest';
import { getMenuAppendTarget } from './getMenuAppendTarget';

describe('getMenuAppendTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('attaches to the focus trap around a dialog', () => {
    document.body.innerHTML =
      '<div id="trap"><div role="dialog"><button id="toggle">Select</button></div></div>';
    expect(getMenuAppendTarget('toggle')).toBe(document.getElementById('trap'));
  });

  it('attaches to the body outside a dialog', () => {
    document.body.innerHTML = '<form><button id="toggle">Select</button></form>';
    expect(getMenuAppendTarget('toggle')).toBe(document.body);
  });

  it('attaches to the body when the toggle is not rendered or has no id', () => {
    expect(getMenuAppendTarget('missing')).toBe(document.body);
    expect(getMenuAppendTarget(undefined)).toBe(document.body);
  });
});
