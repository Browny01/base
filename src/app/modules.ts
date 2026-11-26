import type { LucideIcon } from "lucide-react";
import {
  BarChart3, BookOpenText, CalendarCheck, NotebookPen, Waypoints, Calendar, CircleCheck, Database, FileText, FolderKanban, GraduationCap,
  Home, Inbox, Library, Repeat, Target, Users, Wallet,
} from "lucide-react";
import type { Route } from "./routes";

export interface ModuleDef {
  id: string;
  label: string;
  icon: LucideIcon;
  route: Route;
  /** Roadmap phase for modules not yet built. */
  phase?: number;
  description: string;
  connects?: string[];
}

export const PRIMARY_NAV: ModuleDef[] = [
  { id: "home", label: "Home", icon: Home, route: { kind: "home" }, description: "Your command centre" },
  { id: "inbox", label: "Inbox", icon: Inbox, route: { kind: "inbox" }, description: "Everything you captured" },
  { id: "tasks", label: "My tasks", icon: CircleCheck, route: { kind: "tasks", view: "today" }, description: "Today, upcoming and someday" },
  { id: "pages", label: "Pages", icon: FileText, route: { kind: "pages" }, description: "Documents and notes" },
  { id: "daily", label: "Today's note", icon: NotebookPen, route: { kind: "daily" }, description: "A page for each day" },
];

export const MODULES: ModuleDef[] = [
  { id: "projects", label: "Projects", icon: FolderKanban, route: { kind: "projects" },
    description: "Plan work with milestones, timelines and documents. Progress rolls up from tasks.",
    connects: ["Tasks", "Pages", "Goals", "Finance"] },
  { id: "calendar", label: "Calendar", icon: Calendar, route: { kind: "calendar" },
    description: "Time-block tasks, plan your week and track where time actually goes.",
    connects: ["Tasks", "Habits", "Journal"] },
  { id: "planner", label: "Planner", icon: CalendarCheck, route: { kind: "planner" },
    description: "Plan your day and week against the time you actually have." },
  { id: "goals", label: "Goals", icon: Target, route: { kind: "module", id: "goals" }, phase: 4,
    description: "Connect long-term ambitions to yearly, quarterly and monthly goals, then to everyday work.",
    connects: ["Projects", "Habits", "Learning"] },
  { id: "habits", label: "Habits", icon: Repeat, route: { kind: "module", id: "habits" }, phase: 4,
    description: "Daily and weekly habits, routines, streaks and consistency history.",
    connects: ["Goals", "Calendar", "Journal"] },
  { id: "journal", label: "Journal", icon: BookOpenText, route: { kind: "module", id: "journal" }, phase: 4,
    description: "Daily entries and periodic reviews that surface what you actually did.",
    connects: ["Tasks", "Habits", "Goals"] },
  { id: "databases", label: "Databases", icon: Database, route: { kind: "module", id: "databases" }, phase: 5,
    description: "Custom collections with properties, relations, rollups, formulas and saved views.",
    connects: ["Everything"] },
  { id: "learning", label: "Learning", icon: GraduationCap, route: { kind: "module", id: "learning" }, phase: 6,
    description: "Skills, interests, reading lists and study sessions with progress over time.",
    connects: ["Goals", "Resources", "Calendar"] },
  { id: "finance", label: "Finance", icon: Wallet, route: { kind: "module", id: "finance" }, phase: 6,
    description: "Income, expenses, budgets, subscriptions and net worth with exact decimal maths.",
    connects: ["Projects", "Goals"] },
  { id: "people", label: "People", icon: Users, route: { kind: "module", id: "people" }, phase: 6,
    description: "Contacts, organisations, clients and follow-ups.",
    connects: ["Projects", "Pages", "Calendar"] },
  { id: "resources", label: "Resources", icon: Library, route: { kind: "module", id: "resources" }, phase: 6,
    description: "Files, bookmarks, PDFs and research material, linked to the work they support.",
    connects: ["Pages", "Projects", "Learning"] },
  { id: "insights", label: "Insights", icon: BarChart3, route: { kind: "module", id: "insights" }, phase: 6,
    description: "Time allocation, goal progress and habit consistency compared with your intended priorities.",
    connects: ["Everything"] },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);

export const GRAPH_MODULE: ModuleDef = { id: "graph", label: "Graph", icon: Waypoints, route: { kind: "graph" }, description: "How your pages connect" };
