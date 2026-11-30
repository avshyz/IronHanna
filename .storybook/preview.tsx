import type { Preview } from '@storybook/react-vite'
import { MotionConfig } from 'framer-motion'
import '@fontsource-variable/figtree'
import '@fontsource-variable/nunito'
import '../src/styles.css'

const preview: Preview = {
  parameters: {
    layout: 'centered',
    backgrounds: { disable: true },
    controls: { expanded: true },
  },
  decorators: [
    (Story) => (
      <MotionConfig reducedMotion="user">
        <Story />
      </MotionConfig>
    ),
  ],
}
export default preview
