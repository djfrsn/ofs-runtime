import type { DoctorFlags } from "../actions/doctor.js";
import type { CliCommand } from "../context.js";

/** `ofs doctor [--no-sessions] [--json]`: checks this machine without sending a prompt to any model. */
export const doctorCommand: CliCommand = {
  register(program, context) {
    program
      .command("doctor")
      .description(
        "Check the state folder, Node, git, the adapters, their sign-in and every registered factory (sends no prompt to any model)",
      )
      .option(
        "--no-sessions",
        "skip the sign-in check, which opens one session per adapter (for a machine with no network)",
      )
      .option(
        "--offline",
        "make no request at all: skip the sign-in check and the one request the App check of an identity makes",
      )
      .option("--json", "print as JSON")
      .action(async (opts: DoctorFlags) => {
        const { doctorAction } = await import("../actions/doctor.js");
        await doctorAction(context, opts);
      });
  },
};
