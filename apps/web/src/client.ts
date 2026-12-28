import { session } from "@hotwired/turbo";
import "./stimulus.ts";

// Ordinary links and search forms use document navigation. List controls target their frame.
session.drive = false;
