import type { Meta, StoryObj } from "@storybook/html-vite";
import { renderToStaticMarkup } from "react-dom/server";
import { Header } from "./App.tsx";

const meta = {
  title: "Jargon/Header",
  args: { className: "max-w-5xl" },
  render: (args) => renderToStaticMarkup(<Header {...args} />),
} satisfies Meta<{ className: string; query?: string }>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
