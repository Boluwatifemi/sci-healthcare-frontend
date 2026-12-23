import type { Meta, StoryObj } from '@storybook/nextjs';

import { MultiStepForm } from './MultiStepForm';

const meta: Meta = { title: 'UI/MultiStepForm' };

export default meta;

export const ThreeSteps: StoryObj = {
  render: () => (
    <MultiStepForm
      onSubmit={() => {}}
      steps={[
        { id: 'who', title: 'Patient', content: <p>Choose a patient.</p> },
        { id: 'what', title: 'Care', content: <p>Choose the care.</p> },
        { id: 'ok', title: 'Review', content: <p>Check and confirm.</p> },
      ]}
    />
  ),
};
