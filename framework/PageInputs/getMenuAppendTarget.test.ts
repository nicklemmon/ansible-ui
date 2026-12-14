import { afterEach, describe, expect, it } from 'vitest';
import { getMenuAppendTarget } from './getMenuAppendTarget';

describe('getMenuAppendTarget', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('attaches to the focus trap around a dialog', () => {
    document.body.innerHTML =
      '<div id="trap"><div role="dialog"><button id="toggle">Select</button></div></div>';
    expect(getMenuAppendTarget(document.getElementById('toggle'))).toBe(
      document.getElementById('trap')
    );
  });

  it('uses the given toggle even when the page behind has the same id', () => {
    document.body.innerHTML =
      '<button id="name">Page</button><div id="trap"><div role="dialog"><button id="name" class="in-dialog">Dialog</button></div></div>';
    expect(getMenuAppendTarget(document.querySelector('.in-dialog'))).toBe(
      document.getElementById('trap')
    );
  });

  it('attaches to the body outside a dialog', () => {
    document.body.innerHTML = '<form><button id="toggle">Select</button></form>';
    expect(getMenuAppendTarget(document.getElementById('toggle'))).toBe(document.body);
  });

  it('attaches to the body when the toggle is not rendered', () => {
    expect(getMenuAppendTarget(null)).toBe(document.body);
    expect(getMenuAppendTarget(undefined)).toBe(document.body);
  });
});
