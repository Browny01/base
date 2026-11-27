import { newProperty, newView, OPTION_COLORS } from "@/domain/database";
import { newId } from "@/domain/ids";
import type { Collection, PropertyDef, SelectOption } from "@/domain/types";

const opts = (...names: string[]): SelectOption[] => names.map((name, i) => ({ id: newId(), name, color: OPTION_COLORS[(i + 1) % OPTION_COLORS.length]! }));
const status = (todo: string, doing: string, done: string): SelectOption[] => [
  { id: newId(), name: todo, color: OPTION_COLORS[0]!, group: "todo" },
  { id: newId(), name: doing, color: OPTION_COLORS[1]!, group: "doing" },
  { id: newId(), name: done, color: OPTION_COLORS[2]!, group: "done" },
];

export interface Starter {
  id: string;
  name: string;
  description: string;
  build: () => Pick<Collection, "name" | "description" | "properties" | "views">;
}

function shape(name: string, description: string, properties: PropertyDef[], views: (p: Record<string, PropertyDef>) => Collection["views"]) {
  const byName = Object.fromEntries(properties.map((p) => [p.name, p]));
  return { name, description, properties, views: views(byName) };
}

export const STARTERS: Starter[] = [
  {
    id: "reading",
    name: "Reading list",
    description: "Books with status, rating and genres",
    build: () => {
      const props = [
        newProperty("title", "Title"),
        newProperty("text", "Author"),
        newProperty("status", "Status", { options: status("To read", "Reading", "Finished") }),
        newProperty("rating", "Rating"),
        newProperty("multiSelect", "Genre", { options: opts("Fiction", "Non-fiction", "Business", "Science", "History") }),
        newProperty("number", "Pages"),
        newProperty("date", "Finished on"),
      ];
      return shape("Reading list", "Books to read, reading and finished.", props, (p) => {
        const c = { id: "", properties: props };
        return [
          { ...newView("table", c, "All books"), visible: props.slice(1).map((x) => x.id), aggregates: { [p.Pages!.id]: "sum" } },
          { ...newView("board", c, "By status"), groupBy: p.Status!.id, visible: [p.Author!.id, p.Rating!.id] },
          { ...newView("chart", c, "Genres"), chart: { kind: "donut", xPropId: p.Genre!.id, fn: "count", yPropId: null } },
        ];
      });
    },
  },
  {
    id: "content",
    name: "Content calendar",
    description: "Posts by channel, owner and publish date",
    build: () => {
      const props = [
        newProperty("title", "Title"),
        newProperty("status", "Status", { options: status("Idea", "Drafting", "Published") }),
        newProperty("select", "Channel", { options: opts("Blog", "Newsletter", "YouTube", "LinkedIn") }),
        newProperty("date", "Publish date"),
        newProperty("person", "Owner"),
        newProperty("url", "Link"),
      ];
      return shape("Content calendar", "What's being written, where it goes and when.", props, (p) => {
        const c = { id: "", properties: props };
        return [
          { ...newView("calendar", c, "Calendar"), datePropId: p["Publish date"]!.id, visible: [p.Channel!.id] },
          { ...newView("board", c, "Pipeline"), groupBy: p.Status!.id, visible: [p.Channel!.id, p["Publish date"]!.id, p.Owner!.id] },
          { ...newView("table", c, "All"), visible: props.slice(1).map((x) => x.id) },
        ];
      });
    },
  },
  {
    id: "expenses",
    name: "Expenses",
    description: "Amounts in exact currency, by category",
    build: () => {
      const amount = newProperty("currency", "Amount", { currency: "USD", decimals: 2 });
      const props = [
        newProperty("title", "Item"),
        amount,
        newProperty("select", "Category", { options: opts("Software", "Travel", "Equipment", "Food", "Other") }),
        newProperty("date", "Date"),
        newProperty("checkbox", "Reimbursable"),
        newProperty("formula", "Month", { formula: 'formatDate(prop("Date"), "YYYY-MM")' }),
      ];
      return shape("Expenses", "Spending by category. Amounts are stored as exact cents.", props, (p) => {
        const c = { id: "", properties: props };
        return [
          { ...newView("table", c, "All"), visible: props.slice(1).map((x) => x.id), aggregates: { [amount.id]: "sum" }, sorts: [{ propId: p.Date!.id, dir: "desc" }] },
          { ...newView("chart", c, "By category"), chart: { kind: "bar", xPropId: p.Category!.id, fn: "sum", yPropId: amount.id } },
          { ...newView("table", c, "By month"), groupBy: p.Month!.id, visible: [amount.id, p.Category!.id], aggregates: { [amount.id]: "sum" } },
        ];
      });
    },
  },
];
