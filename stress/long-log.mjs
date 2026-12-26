/**
 * A home with a long past: thousands of finished tasks and one task with a very long event log,
 * read by the command line and by the control room's server while a runner's tasks go on
 * (docs/stress.md). Every task is really run by the executor; its agent is the scripted one that
 * answers inside this process, because a process for each turn would take hours.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stringify } from "yaml";
import { commandLine, makeHome, register } from "./lib/home.mjs";
import { oneOf } from "./lib/random.mjs";
import { built, entry, limitOf, say, scenario } from "./lib/scenario.mjs";
import { percentile, readingProblems } from "./lib/timing.mjs";

const SIZES = {
  /** Finished tasks. */
  OFS_STRESS_TASKS: 2000,
  /** Visits of the one stage of the long task; each writes ten events. */
  OFS_STRESS_VISITS: 800,
  /** Requests to the control room's server. */
  OFS_STRESS_READS: 300,
};
/** After this many requests one more task runs, so that the server has something new to read. */
const READS_PER_TASK = 10;
const COMMAND_RUNS = 5;
const NAME = "past";

const edge = (stage, equals) => ({
  stage,
  when: `The answer is ${equals}.`,
  "x-ofs": { when: { output: "next", equals } },
});

/** A factory of one stage that goes back to itself until its agent says that it is done. */
function writeFactory(dir, visits) {
  const factory = join(dir, "factories", NAME);
  mkdirSync(join(factory, "workers", "foreman"), { recursive: true });
  writeFileSync(
    join(factory, "workers", "foreman", "worker.md"),
    "---\nworkerRole: foreman\nx-role: implementer\n---\nYou work in a stress scenario.\n",
  );
  const work = {
    worker: "foreman",
    prompt: "Do the next part.",
    outputs: "Whether there is more to do.",
    "x-ofs": { maxVisits: visits },
    to: [edge("work", "again"), edge("end", "done")],
  };
  writeFileSync(
    join(factory, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name: NAME,
      repositories: [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "work" },
        stages: { work },
      },
    }),
  );
  return factory;
}

/** Runs tasks to their end inside this process. `run(request, visits)` gives the task's id. */
async function executorOf(env) {
  const { FakeAgent, reply, scriptTable } = await built("exec/fake-agent.js");
  const { openRuntime } = await built("runtime/runtime.js");
  let visits = 1;
  const script = scriptTable([
    {
      kind: "stage",
      stage: "work",
      reply: (turn) =>
        reply.done({ next: turn.meta.visit < visits ? "again" : "done" }),
    },
  ]);
  const runtime = openRuntime({
    env,
    driverFactory: ({ sessions }) => new FakeAgent(script, { sessions }),
  });
  const { executor } = await runtime.prepare(runtime.factories()[0]);
  return {
    async run(request, wanted = 1) {
      visits = wanted;
      const { id } = executor.createTask(request);
      const { status } = await executor.run(id);
      if (status !== "completed") throw new Error(`${id} ended as ${status}`);
      return id;
    },
    close: () => runtime.close(),
  };
}

/** The resident memory of a process, in MB of 1,000,000 bytes (`ps` gives units of 1024). */
function residentMb(pid) {
  const { stdout } = spawnSync("ps", ["-o", "rss=", "-p", String(pid)], {
    encoding: "utf8",
  });
  return (Number(stdout) * 1024) / 1e6;
}

/** The milliseconds each of a few runs of `ofs <args>` took, as processes of their own. */
function timeCommand(env, ...args) {
  return Array.from({ length: COMMAND_RUNS }, () => {
    const began = performance.now();
    const { status, stderr } = spawnSync(process.execPath, [entry, ...args], {
      env,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (status !== 0) throw new Error(`ofs ${args.join(" ")}: ${stderr}`);
    return performance.now() - began;
  });
}

/** The address the server prints once it answers. */
async function addressOf(server) {
  for (let tries = 0; tries < 600; tries += 1) {
    const url = /http:\/\/[\w.:]+/.exec(server.out())?.[0];
    if (url !== undefined) return url;
    await sleep(100);
  }
  throw new Error(`ofs ui gave no address: ${server.out()}`);
}

/** Reads the server again and again. Gives the times by path and the memory after each read. */
async function readServer({ url, pid, paths, reads, random, between }) {
  const times = new Map(paths.map((path) => [path, []]));
  const memory = [];
  for (let read = 0; read < reads; read += 1) {
    if (read % READS_PER_TASK === 0) await between(read);
    // Each path is read at least once, the rest in the seed's order.
    const path = paths[read] ?? oneOf(random, paths);
    const began = performance.now();
    const answer = await fetch(`${url}${path}`);
    await answer.text();
    times.get(path).push(performance.now() - began);
    if (answer.status !== 200) throw new Error(`${path}: ${answer.status}`);
    memory.push(residentMb(pid));
  }
  return { times, memory };
}

await scenario("long-log", SIZES, async ({ dir, size, random }) => {
  const limits = {
    listMs: limitOf("list-ms"),
    taskMs: limitOf("task-ms"),
    memoryMb: limitOf("memory-mb"),
  };
  const home = makeHome(dir, { parallelRuns: 1 });
  const ofs = await commandLine(home, dir);
  await register(ofs, writeFactory(dir, size.OFS_STRESS_VISITS));
  const executor = await executorOf(ofs.env);
  const began = Date.now();
  for (let i = 0; i < size.OFS_STRESS_TASKS; i += 1)
    await executor.run(`finished task ${i}`);
  const long = await executor.run("the long task", size.OFS_STRESS_VISITS);
  const events = (await ofs.must("log", long, "--json")).trim().split("\n");
  say(
    `  ${size.OFS_STRESS_TASKS} finished tasks and one with ${events.length} events, made in ${((Date.now() - began) / 1000).toFixed(0)} s`,
  );

  const list = "/api/tasks";
  const paths = [list, "", "/events", "/course"].map((path) =>
    path === list ? path : `/api/task/${long}${path}`,
  );
  const server = ofs.start("ui", "--port", "0", "--no-open");
  const { times, memory } = await readServer({
    url: await addressOf(server),
    pid: server.child.pid,
    paths,
    reads: size.OFS_STRESS_READS,
    random,
    between: (read) => executor.run(`a task beside the reads, ${read}`),
  });
  server.child.kill("SIGTERM");
  await server.ended;
  await executor.close();

  const readings = [
    {
      what: "ofs tasks",
      samples: timeCommand(ofs.env, "tasks"),
      limit: limits.listMs,
    },
    {
      what: `ofs show ${long}`,
      samples: timeCommand(ofs.env, "show", long),
      limit: limits.taskMs,
    },
    ...[...times].map(([path, samples]) => ({
      what: `GET ${path}`,
      samples,
      limit: path === list ? limits.listMs : limits.taskMs,
    })),
  ];
  for (const { what, samples, limit } of readings)
    say(
      `  ${what}: median ${percentile(samples, 0.5).toFixed(0)} ms, 95th percentile ${percentile(samples, 0.95).toFixed(0)} ms of ${samples.length}, limit ${limit} ms`,
    );
  const most = Math.max(...memory);
  const along = [0.1, 0.25, 0.5, 0.75, 1].map((part) =>
    memory[Math.ceil(memory.length * part) - 1].toFixed(0),
  );
  say(
    `  memory of ofs ui: ${along.join(", ")} MB after a tenth, a quarter, a half, three quarters and all of the reads, at most ${most.toFixed(0)} MB, limit ${limits.memoryMb} MB`,
  );
  const problems = readingProblems(readings);
  if (most > limits.memoryMb)
    problems.push(
      `the server of ofs ui held ${most.toFixed(0)} MB, over the limit of ${limits.memoryMb} MB, in ${memory.length} reads`,
    );
  return problems;
});
