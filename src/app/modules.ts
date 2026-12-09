import type { LucideIcon } from "lucide-react";
import {
  BarChart3, BookOpenText, Bot, CalendarCheck, NotebookPen, Waypoints, Calendar, CircleCheck, Database, FileText, FolderKanban, GraduationCap,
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
  { id: "goals", label: "Goals", icon: Target, route: { kind: "goals" },
    description: "Connect long-term ambitions to yearly, quarterly and monthly goals, then to everyday work.",
    connects: ["Projects", "Habits", "Learning"] },
  { id: "habits", label: "Habits", icon: Repeat, route: { kind: "habits" },
    description: "Daily and weekly habits, routines, streaks and consistency history.",
    connects: ["Goals", "Calendar", "Journal"] },
  { id: "journal", label: "Journal", icon: BookOpenText, route: { kind: "journal" },
    description: "Daily entries and periodic reviews that surface what you actually did.",
    connects: ["Tasks", "Habits", "Goals"] },
  { id: "databases", label: "Databases", icon: Database, route: { kind: "databases" },
    description: "Custom collections with properties, relations, rollups, formulas and saved views.",
    connects: ["Everything"] },
  { id: "learning", label: "Learning", icon: GraduationCap, route: { kind: "learning" },
    description: "Skills, interests, research topics, a library of books and courses, study sessions and progress over time.",
    connects: ["Goals", "Resources", "Calendar"] },
  { id: "finance", label: "Finance", icon: Wallet, route: { kind: "finance" },
    description: "Income, expenses, budgets, subscriptions and net worth with exact decimal maths.",
    connects: ["Projects", "Goals", "People"] },
  { id: "people", label: "People", icon: Users, route: { kind: "people" },
    description: "Contacts, organisations, meeting history, follow-ups and a lightweight sales pipeline.",
    connects: ["Projects", "Pages", "Calendar"] },
  { id: "memory", label: "Memory", icon: Library, route: { kind: "memory" }, description: "Search your private imported library" },
  { id: "resources", label: "Resources", icon: Library, route: { kind: "resources" },
    description: "Files, bookmarks, PDFs and research material, linked to the work they support.",
    connects: ["Pages", "Projects", "Learning"] },
  { id: "insights", label: "Insights", icon: BarChart3, route: { kind: "insights" },
    description: "Time allocation, goal progress and habit consistency compared with your intended priorities.",
    connects: ["Everything"] },
  { id: "agents", label: "Agents", icon: Bot, route: { kind: "agents" },
    description: "What your coding agents and T3 threads are doing, and the questions they need you to answer.",
    connects: ["T3 Code", "Claude Code", "Codex"] },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);

export const GRAPH_MODULE: ModuleDef = { id: "graph", label: "Graph", icon: Waypoints, route: { kind: "graph" }, description: "How your pages connect" };
