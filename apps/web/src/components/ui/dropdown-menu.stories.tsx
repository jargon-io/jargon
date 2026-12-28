import type { Meta, StoryObj } from "@storybook/html-vite";
import { renderToStaticMarkup } from "react-dom/server";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu.tsx";

const meta = {
  title: "UI/Dropdown menu",
  render: () => renderToStaticMarkup(
    <DropdownMenu className="w-fit">
      <DropdownMenuTrigger className="rounded-md border px-3 py-1">Sort results</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Relevance</DropdownMenuItem>
        <DropdownMenuItem>Difficulty</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  ),
} satisfies Meta;

export default meta;
export const Default: StoryObj<typeof meta> = {};
