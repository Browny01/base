import { Node, mergeAttributes } from "@tiptap/core";

export type CalloutTone = "info" | "warning" | "success" | "note";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: (tone?: CalloutTone) => ReturnType;
    };
  }
}

/** A tinted block for asides. Contains regular blocks. */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "paragraph+",
  defining: true,
  addAttributes() {
    return { tone: { default: "info", parseHTML: (el) => el.getAttribute("data-tone"), renderHTML: (a) => ({ "data-tone": a.tone }) } };
  },
  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-callout": "", class: "callout" }), 0];
  },
  addCommands() {
    return {
      setCallout:
        (tone = "info") =>
        ({ commands }) =>
          commands.wrapIn(this.name, { tone }),
    };
  },
});
