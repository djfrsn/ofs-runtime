/** Kit page: the controls (buttons, the segmented control, the command box). */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { SearchField, SelectField } from "../../kit/fields.tsx";
import { Icon } from "../../kit/icons.tsx";
import { SegmentedControl } from "../../kit/segmented.tsx";
import { Group, Specimen } from "./kit-parts.tsx";

export function Controls() {
  const [range, setRange] = useState<"today" | "7d" | "30d" | "all">("7d");
  const [presses, setPresses] = useState(0);
  const [layout, setLayout] = useState<"list" | "board">("list");
  const [factory, setFactory] = useState("all");
  const [query, setQuery] = useState("");
  return (
    <Group id="kit-controls" title="Controls">
      <Specimen name="Button">
        <Button onPress={() => setPresses((n) => n + 1)}>
          Pressed {presses} times
        </Button>
        <Button variant="quiet" icon="chevron" onPress={() => setPresses(0)}>
          Reset
        </Button>
        <Button disabled onPress={() => setPresses(0)}>
          Disabled
        </Button>
        <Button pressed onPress={() => setPresses(0)}>
          Toggled on
        </Button>
        <Button
          variant="quiet"
          iconNode={<Icon name="person" />}
          data-kit="own-icon"
          onPress={() => setPresses(0)}
        >
          Icon given as a node
        </Button>
      </Specimen>
      <Specimen name="SegmentedControl">
        <SegmentedControl
          label="Range"
          value={range}
          onChange={setRange}
          segments={[
            { value: "today", label: "Today" },
            { value: "7d", label: "7 days" },
            { value: "30d", label: "30 days" },
            { value: "all", label: "All" },
          ]}
        />
        <SegmentedControl
          label="Layout"
          value={layout}
          onChange={setLayout}
          segments={[
            { value: "list", label: "List", icon: "list" },
            { value: "board", label: "Board", icon: "kit" },
          ]}
        />
      </Specimen>
      <Specimen name="SelectField and SearchField">
        <div className="flex w-full max-w-180 flex-wrap items-end gap-sm">
          <SearchField
            id="kit-search"
            label="Search"
            name="Search the sample tasks by id or request"
            placeholder="id or words of the request"
            value={query}
            onChange={setQuery}
          />
          <SelectField
            id="kit-factory"
            label="Factory"
            basis="narrow"
            value={factory}
            onChange={setFactory}
            options={[
              { value: "all", label: "All factories" },
              { value: "f-web", label: "web-app" },
              { value: "f-docs", label: "docs-site" },
            ]}
          />
        </div>
      </Specimen>
      <Specimen name="CommandBox">
        <div className="w-full max-w-180">
          <CommandBox command="ofs answer g-sample yes" />
          <CommandBox command={`ofs run --factory web-app "<request>"`} />
        </div>
      </Specimen>
      <Specimen name="CommandBox, long: wraps at spaces, breaks only a word too wide for it">
        <div className="w-full max-w-100">
          <CommandBox command="ofs bench smoke --factory /Users/someone/work/factories/docs-site --runs 3 --scorer exact-match" />
          <CommandBox command="ofs answer g-0123456789abcdef0123456789abcdef0123456789abcdef yes" />
        </div>
      </Specimen>
    </Group>
  );
}
