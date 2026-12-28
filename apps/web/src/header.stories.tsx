import type { Meta, StoryObj } from "@storybook/html-vite";
import { renderToStaticMarkup } from "react-dom/server";
import { Header } from "./components/jargon/header.tsx";

const meta = {
  title: "Jargon/Header",
  args: { width: "max-w-5xl" },
  render: (args) => renderToStaticMarkup(<Header {...args} />),
} satisfies Meta<{ width: string; query?: string }>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
