import type { CliCommand } from "../context.js";
import { benchCommand } from "./bench.js";
import { benchReviewersCommand } from "./bench-reviewers.js";
import { resolveCommand } from "./resolve.js";
import { scoreCommand } from "./score.js";
import { validateCommand } from "./validate.js";
import { registerCommand } from "./register.js";
import { unregisterCommand } from "./unregister.js";
import { checkoutCommand } from "./checkout.js";
import { listCommand } from "./list.js";
import { doctorCommand } from "./doctor.js";
import { modelsCommand } from "./models.js";
import { runCommand } from "./run.js";
import {
  restartCommand,
  startCommand,
  statusCommand,
  stopCommand,
  triggersCommand,
} from "./start.js";
import { gatesCommand } from "./gates.js";
import { answerCommand } from "./answer.js";
import { gateCommand } from "./gate.js";
import { tasksCommand } from "./tasks.js";
import { meetsCommand } from "./meets.js";
import { showCommand } from "./show.js";
import { traceCommand } from "./trace.js";
import { documentCommand } from "./document.js";
import { eventsCommand, logCommand } from "./log.js";
import { cancelCommand } from "./cancel.js";
import { pauseCommand } from "./pause.js";
import { renameCommand } from "./rename.js";
import { reopenCommand } from "./reopen.js";
import { retryCommand } from "./retry.js";
import { acceptCommand } from "./accept.js";
import { resumeCommand } from "./resume.js";
import { cleanCommand } from "./clean.js";
import { mcpCommand } from "./mcp.js";
import { evidenceCommand } from "./evidence.js";
import { controlRoomCommand, uiCommand } from "./ui.js";
import { improveCommand } from "./improve.js";
import { complaintsCommand } from "./complaints.js";
import { verifyCommand } from "./verify.js";
import { viewCommand } from "./view.js";
import { pluginCommand } from "./plugin.js";
import { reviewsCommand } from "./reviews.js";
import { numbersCommand } from "./numbers.js";
import { sayCommand } from "./say.js";
import { takeCommand } from "./take.js";
import { noteCommand } from "./note.js";
import { correctModelsCommand } from "./correct-models.js";
import { autonomyCommand } from "./autonomy.js";
import { execCommand, poolCommand } from "./pool.js";
import { qaCommand } from "./qa.js";
import { markCommand } from "./mark.js";
import { doneCommand } from "./done.js";
import { queueCommand } from "./queue.js";

/** Every CLI command, in help order. Later milestones append theirs here. */
export const commands: readonly CliCommand[] = [
  validateCommand,
  resolveCommand,
  registerCommand,
  unregisterCommand,
  checkoutCommand,
  listCommand,
  doctorCommand,
  modelsCommand,
  runCommand,
  startCommand,
  statusCommand,
  stopCommand,
  restartCommand,
  gatesCommand,
  answerCommand,
  gateCommand,
  tasksCommand,
  meetsCommand,
  showCommand,
  traceCommand,
  documentCommand,
  logCommand,
  eventsCommand,
  verifyCommand,
  cancelCommand,
  pauseCommand,
  retryCommand,
  reopenCommand,
  acceptCommand,
  resumeCommand,
  cleanCommand,
  mcpCommand,
  scoreCommand,
  benchCommand,
  // After `bench`: adds `ofs bench reviewers` to it.
  benchReviewersCommand,
  evidenceCommand,
  uiCommand,
  controlRoomCommand,
  viewCommand,
  pluginCommand,
  improveCommand,
  complaintsCommand,
  reviewsCommand,
  numbersCommand,
  triggersCommand,
  sayCommand,
  takeCommand,
  noteCommand,
  renameCommand,
  correctModelsCommand,
  autonomyCommand,
  execCommand,
  poolCommand,
  qaCommand,
  markCommand,
  doneCommand,
  queueCommand,
];
