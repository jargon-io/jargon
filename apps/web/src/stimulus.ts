import { Application } from "@hotwired/stimulus";
import Audio from "./controllers/audio.ts";
import DropdownMenu from "./controllers/dropdown-menu.ts";
import List from "./controllers/list.ts";
import Outline from "./controllers/outline.ts";
import Picture from "./controllers/picture.ts";

const application = Application.start();
application.register("audio", Audio);
application.register("dropdown-menu", DropdownMenu);
application.register("list", List);
application.register("outline", Outline);
application.register("picture", Picture);
