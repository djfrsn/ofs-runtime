/** The text of one version of a document, asked for once and shared by every place that shows it. */
import { useQuery } from "@tanstack/react-query";
import { useServices } from "../../shell/services.ts";
import { documentPath } from "./depth-reads.ts";

/** The address of one version of a document, as its own page. */
export const versionPath = (task: string, name: string, version: number) =>
  `${documentPath(task, name)}?version=${version}`;

/** What that address answers, as text. */
export function useDocumentText(path: string) {
  const { ask } = useServices();
  return useQuery({
    queryKey: ["task-document", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return reply.text();
    },
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}
