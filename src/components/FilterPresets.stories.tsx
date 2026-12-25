import type { Meta, StoryObj } from '@storybook/nextjs';

import { LocaleProvider } from '@/i18n/LocaleContext';

import { FilterPresets } from './FilterPresets';

const meta: Meta = { title: 'Filters/FilterPresets' };
export default meta;

// Filters in use with nothing saved yet: offers to name and save them.
export const UnsavedFilters: StoryObj = {
  render: () => (
    <LocaleProvider>
      <FilterPresets
        scope="directory"
        current={{ q: 'dental', country: 'NG' }}
        onApply={() => {}}
      />
    </LocaleProvider>
  ),
};
