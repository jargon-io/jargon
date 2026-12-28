import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/html-vite";
import { mergeConfig } from "vite";

const config: StorybookConfig = {
  staticDirs: ["../public"],
  stories: ["../src/**/*.stories.tsx"],
  framework: "@storybook/html-vite",
  viteFinal: (viteConfig) => mergeConfig(viteConfig, {
    resolve: {
      // The stories render in the browser and only use the database package's rendering helpers.
      alias: [{ find: /^@jargon\/db$/, replacement: fileURLToPath(new URL("../../../packages/db/src/browser.ts", import.meta.url)) }],
    },
  }),
};

export default config;
