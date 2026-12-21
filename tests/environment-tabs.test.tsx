// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EnvironmentTabs } from '../src/components/environment-tabs';
import type { Environment } from '../src/lib/models';
afterEach(cleanup);
const environments = ['Development', 'Staging', 'Production'].map((name, index): Environment => ({
  id: 'environment-' + index,
  service_id: 'service',
  name,
  revision: 0,
  updated_at: new Date(0).toISOString(),
  payload: { version: 1, iv: '', data: '' },
}));
function Tabs() {
  const [selected, setSelected] = useState(environments[0].id);
  return (
    <EnvironmentTabs
      environments={environments}
      selectedId={selected}
      panelId="panel"
      onSelect={setSelected}
    />
  );
}
const tab = (name: string) => screen.getByRole('tab', { name });
it('keeps only the selected tab in the Tab sequence', () => {
  render(<Tabs />);
  expect(environments.map(({ name }) => tab(name).tabIndex)).toEqual([0, -1, -1]);
});
it('moves selection and focus with arrow, Home, and End keys', () => {
  render(<Tabs />);
  tab('Development').focus();
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  const selected = () => document.activeElement?.textContent;
  press('ArrowRight');
  expect(selected()).toBe('Staging');
  expect(tab('Staging').getAttribute('aria-selected')).toBe('true');
  expect(tab('Staging').tabIndex).toBe(0);
  press('End');
  expect(selected()).toBe('Production');
  press('ArrowRight');
  expect(selected()).toBe('Development');
  press('ArrowLeft');
  expect(selected()).toBe('Production');
  press('Home');
  expect(selected()).toBe('Development');
  expect(tab('Development').getAttribute('aria-selected')).toBe('true');
});
it('marks production environments whatever their capitalization', () => {
  const named = (name: string) => ({ ...environments[0], id: name, name });
  render(
    <EnvironmentTabs
      environments={[named('production'), named('Staging')]}
      selectedId="production"
      panelId="panel"
      onSelect={() => {}}
    />,
  );
  expect(tab('production').querySelector('.env-dot.production')).not.toBeNull();
  expect(tab('Staging').querySelector('.env-dot.production')).toBeNull();
});
