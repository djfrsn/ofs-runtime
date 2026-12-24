/**
 * cmdk's command list, in Base UI's dialog. Not cmdk's own `Command.Dialog`: that one is Radix's
 * dialog, which locks scrolling with a <style> element the policy refuses.
 */
import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { useState } from "react";

const COMMANDS = ["Go to tasks", "Go to blueprint", "Go to metrics"];

export function Palette() {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("no command");
  return (
    <>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger>Open commands</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop className="backdrop" />
          <Dialog.Popup className="popup dialog">
            <Dialog.Title>Commands</Dialog.Title>
            <Command label="Search the commands">
              <Command.Input placeholder="Type a command" />
              <Command.List>
                <Command.Empty>No such command</Command.Empty>
                {COMMANDS.map((command) => (
                  <Command.Item
                    key={command}
                    onSelect={() => {
                      setChosen(command);
                      setOpen(false);
                    }}
                  >
                    {command}
                  </Command.Item>
                ))}
              </Command.List>
            </Command>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      <span>Chosen: {chosen}</span>
    </>
  );
}
