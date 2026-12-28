import type { StorybookConfig } from "@storybook/html-vite";

const config: StorybookConfig = {
  staticDirs: ["../public"],
  stories: ["../src/**/*.stories.tsx"],
  framework: "@storybook/html-vite",
};

export default config;
