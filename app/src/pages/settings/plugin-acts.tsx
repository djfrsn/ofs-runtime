/**
 * Disabling and enabling a plugin for this factory, as `ofs plugin disable` and `enable` do.
 * Enabling grants it all that it asks for, so the page says what that is before it is done.
 */
import type { PluginData } from "../../contributions/reads.ts";
import { Button } from "../../kit/button.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { SettingFacts } from "../../kit/settings.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { missingWords } from "./plugin-words.ts";
import { pluginOff, pluginOn, useSettingActs } from "./acts.ts";

interface Which {
  readonly factory: string;
  readonly plugin: PluginData;
}

/** A button this session may not press, with why. */
const Closed = (props: { readonly text: string; readonly off: string }) => (
  <Tooltip text={props.off}>
    <Button size="small" aria-disabled>
      {props.text}
    </Button>
  </Tooltip>
);

const About = ({ name }: Pick<PluginData, "name">) => (
  <span className="kit-spoken">: {name}</span>
);

export function Disable({ factory, plugin }: Which) {
  const { off, busy, give } = useSettingActs();
  const text = "Disable on this factory";
  if (off !== undefined) return <Closed text={text} off={off} />;
  return (
    <Button
      size="small"
      loading={busy}
      loadingLabel="Disabling"
      onClick={() => give(pluginOff({ factory, plugin: plugin.id }))}
    >
      {text}
      <About name={plugin.name} />
    </Button>
  );
}

const listed = (names: readonly string[]) =>
  names.length === 0 ? "None" : names.join(", ");

export function Enable(props: Which & { readonly again?: true }) {
  const { factory, plugin, again } = props;
  const { off, busy, give } = useSettingActs();
  const text = again === true ? "Enable again" : "Enable on this factory";
  if (off !== undefined) return <Closed text={text} off={off} />;
  const { asks: permissions, credentials } = plugin;
  const events = plugin.subscribes.map(
    ({ type, version }) => `${type}@${version}`,
  );
  const grant = () =>
    give(
      pluginOn({
        factory,
        plugin: plugin.id,
        permissions,
        events,
        credentials,
      }),
    );
  return (
    <Dialog
      title={`Enable ${plugin.name} on this factory?`}
      description={
        plugin.missing.length === 0
          ? "It is started for this factory from now on, and is granted what it asks for:"
          : `It is granted what it asks for, and is not started until it has a valid value for ${missingWords(plugin)}, set in a terminal. Its card then shows the command.`
      }
      trigger={
        <Button size="small" loading={busy} loadingLabel="Enabling">
          {text}
          <About name={plugin.name} />
        </Button>
      }
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          <DialogClose>
            <Button look="primary" onClick={grant}>
              Enable
            </Button>
          </DialogClose>
        </>
      }
    >
      <SettingFacts
        facts={[
          { label: "Permissions", value: listed(permissions) },
          { label: "Events it reads", value: listed(events) },
          { label: "Credentials", value: listed(credentials) },
        ]}
      />
    </Dialog>
  );
}
