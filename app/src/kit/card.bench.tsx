import { LONG_TEXT, OnSurfaces, State } from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { Card, Divider, Section } from "./card.tsx";

const states = (surface: string) => (
  <>
    <State name="card">
      <Card>Two checks ran and both passed.</Card>
    </State>
    <State name="card, long text">
      <Card>{LONG_TEXT}</Card>
    </State>
    <State name="card, empty">
      <Card>{null}</Card>
    </State>
    <State name="section">
      <Section title={`Checks on ${surface}`} level={3}>
        Two checks ran and both passed.
      </Section>
    </State>
    <State name="section, with a control">
      <Section
        title={`Runners on ${surface}`}
        level={3}
        action={<Button dense>Add</Button>}
      >
        One runner is idle.
      </Section>
    </State>
    <State name="section, long text">
      <Section title={`${LONG_TEXT} on ${surface}`} level={3}>
        {LONG_TEXT}
      </Section>
    </State>
    <State name="divider">
      <Card>
        Above
        <Divider />
        Below
      </Card>
    </State>
  </>
);

export const CardBench = () => <OnSurfaces states={states} />;
