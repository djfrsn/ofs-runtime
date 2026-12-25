/**
 * Labelling a scorer's sample from the control room (docs/ui.md, "Acting from the page"):
 * `GET /api/label-walk` says what to label and nothing of the judge's verdicts, and
 * `POST /api/act/label` gives them back with the last label of the walk. Run over a copy of the fixture home, whose docs factory has two scorers with two verdicts each.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  LABEL_PATH,
  type LabelBody,
  Labelled,
} from "../../src/app/act-label.js";
import type { LabelWalkResponse } from "../../src/ui/server/api/label-walk-types.js";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import { closeHolders } from "../runtime/helpers.js";
import { FIXTURE_HOOK_MS, makeFixture, type Fixture } from "../ui/helpers.js";
import { AGENT, PERSON, refusal, room, type Room } from "./act-helpers.js";

let fixture: Fixture;
let docs: string;
beforeAll(async () => {
  fixture = await makeFixture();
  docs = fixture.manifest.factories["docs"]?.id ?? "";
}, FIXTURE_HOOK_MS);
afterEach(closeHolders);
afterAll(() => fixture?.cleanup());

const walkPath = (scorer: string, key?: string) =>
  `/api/label-walk?factory=${docs}&scorer=${scorer}${key === undefined ? "" : `&key=${encodeURIComponent(key)}`}`;

async function walk(r: Room, scorer: string, key?: string) {
  const reply = await r.get(walkPath(scorer, key));
  expect(reply.status, reply.body).toBe(200);
  const answer: LabelWalkResponse = JSON.parse(reply.body);
  return { answer, body: reply.body };
}

/** Where the labels and the record of a scorer of the docs factory are kept. */
const kept = (scorer: string, file: string) =>
  join(fixture.manifest.home, "factories", docs, "scorers", scorer, file);
const labelsOf = (scorer: string) => kept(scorer, "labels.json");
const recordOf = (scorer: string) => kept(scorer, "agreement.json");

describe("the label walk of a scorer", () => {
  it("gives a sample with what the judge was shown and without its verdict, then records a person's label with who gave it and how, and still says nothing of the verdict", async () => {
    const r = await room(fixture.manifest.home);
    const { answer, body } = await walk(r, "clarity");
    expect(answer.scorer).toMatchObject({
      slug: "clarity",
      labels: [
        { value: "clear", description: "Reads clearly." },
        { value: "unclear", description: "Hard to follow." },
      ],
      minSamples: 20,
    });
    expect(answer).toMatchObject({ samples: 2, labelled: 0, of: 2 });
    expect(answer.todo).toHaveLength(2);
    const { sample } = answer;
    if (sample === undefined) throw new Error("no sample");
    expect(sample.key).toBe(answer.todo[0]);
    expect(sample.evidence).toContain("### Task request");
    // Nothing of the answer says what the judge said: no field for it, and not its words.
    expect(body).not.toMatch(/"judge"|"passed"|"score"|"scripted"/);

    const sent = await r.act(LABEL_PATH, {
      factory: docs,
      scorer: "clarity",
      key: sample.key,
      label: "unclear",
    });
    expect(sent.status, sent.body).toBe(200);
    const said = Labelled.parse(JSON.parse(sent.body));
    expect(said).toMatchObject({ key: sample.key, labelled: 1, left: 1 });
    // One sample waits, so the answer has no verdict and no agreement.
    expect(sent.body).not.toMatch(/"judge"|"verdicts"|"agrees"|"passed"/);
    expect(sample.key.startsWith(`${said.taskId}/`)).toBe(true);
    expect(existsSync(recordOf("clarity"))).toBe(false);
    const stored: unknown = JSON.parse(
      readFileSync(labelsOf("clarity"), "utf8"),
    );
    expect(stored).toMatchObject({
      labels: {
        [sample.key]: {
          label: "unclear",
          channel: "control-room",
          actor: { kind: "person", name: "sam", via: "control-room" },
        },
      },
    });
    // The walk goes on where it was: the other sample is next, on any later reading.
    const next = (await walk(r, "clarity")).answer;
    expect(next).toMatchObject({ labelled: 1, of: 2 });
    expect(next.todo).toEqual([answer.todo[1]]);
    expect(next.sample?.key).toBe(answer.todo[1]);
  });

  it("says nothing of the verdicts of a validated scorer before the last label of the walk, though the first may end its trust", async () => {
    const r = await room(fixture.manifest.home);
    // The fixture's record is made up and validates the scorer; its own labels are too few.
    const { answer, body: before } = await walk(r, "docs-quality");
    expect(answer).toMatchObject({ of: 2, labelled: 0 });
    const validatedNow = async () => {
      const { body } = await r.get("/api/measure");
      const { scorers }: MeasureResponse = JSON.parse(body);
      return scorers.find(
        ({ factory, slug }) => factory.id === docs && slug === "docs-quality",
      )?.validated;
    };
    expect(await validatedNow()).toBe(true);
    const label = async (key: string | undefined) => {
      const sent = await r.act(LABEL_PATH, {
        factory: docs,
        scorer: "docs-quality",
        key,
        label: "weak",
      });
      expect(sent.status, sent.body).toBe(200);
      return Labelled.parse(JSON.parse(sent.body));
    };
    const first = await label(answer.todo[0]);
    // Whole: no verdict, no count and not that trust is lost.
    expect(first).toEqual({
      key: answer.todo[0],
      taskId: answer.todo[0]?.split("/")[0],
      labelled: 1,
      left: 1,
    });
    const { body: between } = await walk(r, "docs-quality");
    for (const body of [before, between])
      expect(body).not.toMatch(/"validated"|"reason"|"agreement"|"failed"/);
    // The label counts at once all the same.
    expect(await validatedNow()).toBe(false);
    const last = await label(answer.todo[1]);
    expect(last).toMatchObject({
      labelled: 2,
      left: 0,
      agreement: {
        n: 2,
        passed: { n: 2, agreed: 0 },
        missing: expect.stringContaining("10 more labels needed"),
      },
    });
    expect(last.verdicts?.map((one) => [one.label, one.agrees])).toEqual([
      ["weak", false],
      ["weak", false],
    ]);
    expect(last.verdicts?.[0]?.judge.reason).toMatch(/\S/);
    const record: unknown = JSON.parse(
      readFileSync(recordOf("docs-quality"), "utf8"),
    );
    expect(record).toMatchObject({ n: 2, validated: false });
    const { answer: after, body } = await walk(r, "docs-quality");
    expect(after).toMatchObject({ todo: [], later: [], validated: false });
    expect(after.sample).toBeUndefined();
    expect(after.agreement).toMatchObject({ n: 2 });
    // Reading the walk again does not give the verdicts.
    expect(body).not.toMatch(/"judge"|"verdicts"|"pairs"/);
  });
});

describe("what may not be labelled, and by whom", () => {
  it("refuses a label the scorer does not define, a sample without a verdict, and a scorer or a factory that is not there, each with the command", async () => {
    const r = await room(fixture.manifest.home);
    const { answer } = await walk(r, "clarity");
    const key = answer.todo[0] ?? answer.sample?.key ?? "";
    const act = (body: Partial<LabelBody> & { extra?: number }) =>
      r.act(LABEL_PATH, {
        factory: docs,
        scorer: "clarity",
        key,
        label: "clear",
        ...body,
      });
    const unknown = await act({ label: "splendid" });
    expect(unknown.status).toBe(422);
    expect(refusal(unknown)).toMatchObject({
      error: expect.stringContaining("is not defined by scorer Clarity"),
      command: `ofs score agreement clarity --factory ${docs} --labels '<a file with your labels>'`,
    });
    expect((await act({ key: "t-nothere/implementer" })).status).toBe(404);
    expect((await act({ scorer: "no-such" })).status).toBe(404);
    expect((await act({ factory: "no-such-factory" })).status).toBe(404);
    expect((await act({ extra: 1 })).status).toBe(400);
    expect((await r.get(walkPath("no-such"))).status).toBe(404);
    expect(
      (await r.get("/api/label-walk?factory=nope&scorer=clarity")).status,
    ).toBe(404);
  });

  it("is a person's act alone: a delegate, an agent and a control room that only reads label nothing", async () => {
    const before = existsSync(labelsOf("clarity"))
      ? readFileSync(labelsOf("clarity"), "utf8")
      : undefined;
    const body = {
      factory: docs,
      scorer: "clarity",
      key: "t-any/implementer",
      label: "clear",
    };
    const delegate = await room(fixture.manifest.home, AGENT);
    const refused = await delegate.act(LABEL_PATH, body);
    expect(refused.status).toBe(403);
    expect(refusal(refused).error).toMatch(/only a person labels/);
    const agent = await room(fixture.manifest.home, { CLAUDECODE: "1" });
    expect((await agent.act(LABEL_PATH, body, "none")).status).toBe(403);
    const reading = await room(fixture.manifest.home, PERSON, {
      readOnly: true,
    });
    expect((await reading.act(LABEL_PATH, body, "none")).status).toBe(403);
    const after = existsSync(labelsOf("clarity"))
      ? readFileSync(labelsOf("clarity"), "utf8")
      : undefined;
    expect(after).toBe(before);
  });
});

describe("a scorer with fewer verdicts than its validation needs", () => {
  it("is told no verdict with the last label there is: the walk goes on with what is scored next", async () => {
    const r = await room(fixture.manifest.home);
    // Two of twenty; the tests above may have labelled one.
    for (const key of (await walk(r, "clarity")).answer.todo) {
      const sent = await r.act(LABEL_PATH, {
        factory: docs,
        scorer: "clarity",
        key,
        label: "clear",
      });
      expect(sent.status, sent.body).toBe(200);
      expect(sent.body).not.toMatch(/"judge"|"verdicts"|"agrees"|"passed"/);
    }
    const { answer, body } = await walk(r, "clarity");
    expect(answer).toMatchObject({ labelled: 2, of: 2, todo: [], later: [] });
    expect(body).not.toMatch(/"validated"|"reason"|"agreement"/);
    expect(existsSync(recordOf("clarity"))).toBe(false);
  });
});
