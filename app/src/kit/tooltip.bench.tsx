import { LONG_TEXT, OnSurfaces, State } from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { Tooltip } from "./tooltip.tsx";

const states = () => (
  <>
    <State name="closed">
      <Tooltip text="Starts a new turn">
        <Button>Retry</Button>
      </Tooltip>
    </State>
    <State name="open" wide>
      <div className="bench-room">
        <Tooltip text="Starts a new turn" open>
          <Button>Retry</Button>
        </Tooltip>
      </div>
    </State>
    <State name="open, long text" wide>
      <div className="bench-room">
        <Tooltip text={LONG_TEXT} open>
          <Button>Retry</Button>
        </Tooltip>
      </div>
    </State>
    <State name="no text">
      <Tooltip text="" open>
        <Button>Retry</Button>
      </Tooltip>
    </State>
  </>
);

export const TooltipBench = () => <OnSurfaces states={states} />;
