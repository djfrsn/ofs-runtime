/** The findings of a review, each as a line that opens to all of its words. */
import { ReviewFinding } from "../../kit/review-round.tsx";
import { Markdown } from "../../markdown.tsx";
import type { ReviewData } from "./depth-reads.ts";
import { TaskFile } from "./editor.tsx";
import { findingWords } from "./finding-words.ts";
import type { TaskData } from "./reads.ts";

/** Why a finding stands in the way, by the kind the reviewer gave. */
const WHY_BLOCKS = new Map([
  ["criterion", "a criterion is not met"],
  ["security", "a security problem"],
  ["data-loss", "data can be lost"],
  ["regression", "something that worked breaks"],
  ["harm", "it does harm"],
  ["false-statement", "it says something that is not true"],
]);

type Finding = ReviewData["findings"][number];

/** An old review does not say it of its findings: none of them is called a blocker then. */
export const isBlocker = ({ blocks }: Finding) =>
  blocks !== undefined && blocks !== "none";

export const baseName = (file: string) => file.slice(file.lastIndexOf("/") + 1);

/** Each finding of a review as a line that opens to all of its words. */
export const Findings = (props: {
  readonly task: TaskData;
  readonly findings: readonly Finding[];
}) =>
  props.findings.map((finding) => {
    const { file, line, severity, description, blocks } = finding;
    const { title, rest } = findingWords(description);
    return (
      <ReviewFinding
        key={`${file}:${line}:${description}`}
        title={title}
        place={line > 0 ? `${baseName(file)}:${line}` : baseName(file)}
        at={<TaskFile task={props.task} file={file} line={line} says />}
        severity={severity}
        blocks={isBlocker(finding)}
        about={
          isBlocker(finding)
            ? `${severity.charAt(0).toUpperCase()}${severity.slice(1)} · ${WHY_BLOCKS.get(blocks ?? "") ?? `blocks ${blocks}`}`
            : undefined
        }
        text={rest && <Markdown text={rest} inCard />}
      />
    );
  });
