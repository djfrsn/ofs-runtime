import {
  LONG_TEXT,
  OnSurfaces,
  State,
  Touched,
  useHeld,
} from "../workbench/states.tsx";
import { Button, IconButton } from "./button.tsx";
import { CloseIcon } from "./icons.tsx";

const LOOKS = ["primary", "secondary", "ghost"] as const;

/** Turns between its two labels, to see that its width holds. */
function Saves() {
  const [saving, setSaving] = useHeld(false);
  return (
    <>
      <Button loading={saving} loadingLabel="Saving the plan">
        Save
      </Button>{" "}
      <Button look="ghost" onClick={() => setSaving(!saving)}>
        Turn
      </Button>
    </>
  );
}

const states = () => (
  <>
    {LOOKS.map((look) => (
      <Touched
        key={look}
        of={look}
        draw={() => <Button look={look}>Start the task</Button>}
      />
    ))}
    {LOOKS.map((look) => (
      <State key={look} name={`${look}, disabled`}>
        <Button look={look} disabled>
          Start the task
        </Button>
      </State>
    ))}
    {LOOKS.map((look) => (
      <State key={look} name={`${look}, loading`}>
        <Button look={look} loading loadingLabel="Starting">
          Start the task
        </Button>
      </State>
    ))}
    <State name="dense">
      <Button look="primary" dense>
        Merge
      </Button>{" "}
      <Button dense>Retry</Button>
    </State>
    <State name="turns to loading and back">
      <Saves />
    </State>
    <State name="long text">
      <Button>{LONG_TEXT}</Button>
    </State>
    <Touched
      of="icon"
      draw={() => <IconButton label="Close" icon={<CloseIcon />} />}
    />
    <State name="icon, disabled">
      <IconButton label="Close" icon={<CloseIcon />} disabled />
    </State>
  </>
);

export const ButtonBench = () => <OnSurfaces states={states} />;
