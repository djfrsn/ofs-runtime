/** What an agent wrote, as it is to be read: the page gives it as Markdown (`markdown.tsx`). */
import type { ReactNode } from "react";
import "./agent-text.css";

export const AgentText = (props: { readonly children: ReactNode }) => (
  <div className="ofs-agent-text">{props.children}</div>
);
