/**
 * The rule against destructive commands judges a command by what it changes itself, and not by what
 * else stands in the line (docs/harness.md, "What a command changes"). Every row says how the line
 * was decided before, by the whole line, and how it is now; both columns are checked.
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  defaultPermissionPolicy,
  type PermissionDecision,
  type PermissionPolicy,
} from "../../src/harness/permissions.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { decideTurnPermission } from "../../src/harness/permissions-turn.js";
import { reasonAlone } from "../../src/model/commands.js";
import { tempDir } from "./helpers.js";

type Row = [command: string, before: "allow" | "deny", after: "allow" | "deny"];

let temp: ReturnType<typeof tempDir>;
let workspace: string;
let policy: PermissionPolicy;

/**
 * The workspace has `src/` and `docs/`, a link `away` to a folder outside, a link `made` to a file
 * outside that does not exist, and a link `src/up` to that folder.
 */
beforeAll(() => {
  temp = tempDir("targets");
  const home = path.join(temp.dir, ".ofs");
  workspace = path.join(home, "factories", "f-1", "workspaces", "t-1", "repo");
  mkdirSync(path.join(workspace, "src", "deep"), { recursive: true });
  mkdirSync(path.join(workspace, "docs"));
  writeFileSync(path.join(workspace, "src", "a.ts"), "");
  const code = path.join(temp.dir, "code", "in");
  mkdirSync(code, { recursive: true });
  symlinkSync(code, path.join(workspace, "away"), "junction");
  symlinkSync(code, path.join(workspace, "src", "up"), "junction");
  const nowhere = path.join(temp.dir, "code", "none");
  symlinkSync(nowhere, path.join(workspace, "made"), "junction");
  policy = defaultPermissionPolicy({ OFS_HOME: home });
});
afterAll(() => temp.cleanup());

function decide(command: string, by = policy): PermissionDecision {
  const paths = commandPaths(command);
  const query = { kind: "execute", title: command, command, paths, workspace };
  return evaluatePermission(by, query);
}

/** The rule without its reading of the targets decides by the whole line, as it did before. */
const decideBefore = (command: string) =>
  decide(command, {
    ...policy,
    rules: policy.rules.map((rule) => ({ ...rule, targets: undefined })),
  });

function check(rows: Row[]): void {
  const said = rows.map(([command]) => [
    command,
    decideBefore(command).action,
    decide(command).action,
  ]);
  expect(said).toEqual(rows);
}

/** Lines that change something outside, or whose target is not known. */
const HARMFUL: Row[] = [
  // Quotes and pieces of a word.
  ['rm -rf "/elsewhere/x"', "deny", "deny"],
  ["rm -rf /else'where'/x", "deny", "deny"],
  ["'rm' -rf /elsewhere/x", "deny", "deny"],
  ['r""m -rf /elsewhere/x', "allow", "deny"],
  ["/bin/rm -rf /elsewhere/x", "deny", "deny"],
  // Redirects.
  ["echo x >| /elsewhere/x", "deny", "deny"],
  ["npm test &> /elsewhere/log", "deny", "deny"],
  ["npm test &>>/elsewhere/log", "deny", "deny"],
  ["npm test >& /elsewhere/log", "deny", "deny"],
  ["echo x >>/elsewhere/x", "deny", "deny"],
  ["npm test 2>/elsewhere/err", "deny", "deny"],
  ["npm test > out.txt 2> err.txt 3> /elsewhere/x", "deny", "deny"],
  [">/elsewhere/x echo hi", "deny", "deny"],
  ["{ echo a; echo b; } > /elsewhere/x", "deny", "deny"],
  ["echo hi > /dev/null/../elsewhere", "deny", "deny"],
  ["npm test 2>&1 | tee /elsewhere/log > out.txt", "deny", "deny"],
  ["npm test | tee >(cat > /elsewhere/x)", "deny", "deny"],
  ["cp a.ts /elsewhere/a.ts > log.txt", "deny", "deny"],
  ["curl -sSLo /elsewhere/x https://example.invalid > log", "deny", "deny"],
  ["git -C /elsewhere reset --hard > log.txt", "deny", "deny"],
  // Options, and what is glued to them.
  ["rm -- -x /elsewhere/y", "deny", "deny"],
  ["mv -t /elsewhere a.ts", "deny", "deny"],
  ["mv --target-directory=/elsewhere a.ts", "deny", "deny"],
  ["mv -S .bak a.ts /elsewhere/b.ts", "deny", "deny"],
  ["mv /elsewhere/a.ts .", "deny", "deny"],
  ["truncate -s 0 /elsewhere/log", "deny", "deny"],
  ["chmod -R 777 /elsewhere", "deny", "deny"],
  ["chown -R me:me src /elsewhere", "deny", "deny"],
  ["dd if=a.img of=/elsewhere/disk bs=1m", "deny", "deny"],
  ["shred -u /elsewhere/key", "deny", "deny"],
  ["find /elsewhere -name '*.log' -delete", "deny", "deny"],
  ["find src ../other -type f -delete", "deny", "deny"],
  ["find . -name x -fprint /elsewhere/x -delete", "deny", "deny"],
  ["find ../other -exec rm {} +", "deny", "deny"],
  ["cat /elsewhere/x; find -E away/ -delete", "deny", "deny"],
  ["cat /elsewhere/x; find -x away/ -name x -delete", "deny", "deny"],
  ["cat /elsewhere/x; find -f away/ -- -delete", "deny", "deny"],
  ["cat /elsewhere/x; find -L . -name x -delete", "deny", "deny"],
  ["cat /elsewhere/x; nice find -L . -name x -delete", "deny", "deny"],
  ["cat /elsewhere/x; find away/ -exec rm {} +", "deny", "deny"],
  ["git -C /elsewhere clean -fdx", "deny", "deny"],
  ["git -c core.worktree=/elsewhere clean -fd", "deny", "deny"],
  ["GIT_WORK_TREE=/elsewhere git clean -fd", "deny", "deny"],
  // The folder of the command.
  ["cd /elsewhere && rm -rf .", "deny", "deny"],
  ["cd /elsewhere; echo x > here.txt", "deny", "deny"],
  ["cd && rm -rf Documents /elsewhere", "deny", "deny"],
  ["cd src; rm ../../x", "deny", "deny"],
  ["cd nowhere; rm -rf ../x", "deny", "deny"],
  ["(cd src && ls); rm -rf ../x", "deny", "deny"],
  ["cd src || rm -rf ../x", "deny", "deny"],
  ["! cd src && rm -rf ../x", "deny", "deny"],
  ["cd src | cat; rm -rf ../x", "deny", "deny"],
  ["echo | cd src && rm -rf ../x", "deny", "deny"],
  ["ls | head -1 | cd src && echo x > ../x", "deny", "deny"],
  ["true |& cd src && rm -rf ../x", "deny", "deny"],
  ["cd src | cd src && rm -rf ../x", "deny", "deny"],
  ["cd src && cd ../.. && rm -rf x", "deny", "deny"],
  ["builtin cd /elsewhere && rm -rf x", "deny", "deny"],
  ["pushd /elsewhere && rm -rf x", "deny", "deny"],
  ["for i in 1 2; do rm -rf x; cd ..; done", "deny", "deny"],
  ["CDPATH=/elsewhere; cd x && rm -rf y", "deny", "deny"],
  ['cd "$DIR" && rm -rf build', "deny", "deny"],
  // Names a shell makes.
  ["rm -rf {/elsewhere/x,build}", "allow", "deny"],
  ["rm -rf src/{a,../../x}", "allow", "deny"],
  ["rm -rf /elsewhere/*", "deny", "deny"],
  ["chmod -R 777 .*", "allow", "deny"],
  ["rm -rf ~/x", "deny", "deny"],
  ["rm -rf ~other/x", "allow", "deny"],
  ["rm -rf ~+/../x", "allow", "deny"],
  ["f=/elsewhere/x; rm -rf $f", "deny", "deny"],
  ["for f in /elsewhere/*; do rm $f; done", "deny", "deny"],
  ["echo x > $(cat name.txt)", "deny", "deny"],
  ["rm -rf `cat name.txt`", "allow", "deny"],
  ["echo $(rm -rf /elsewhere/x)", "deny", "deny"],
  ['echo "$(cd /elsewhere && rm -rf x)"', "deny", "deny"],
  // Links.
  ["echo x > away/x", "allow", "deny"],
  ["rm -rf src/up/x", "allow", "deny"],
  ["rm -rf away/", "allow", "deny"],
  ["rm -rf away/../x", "allow", "deny"],
  ["echo x > made", "allow", "deny"],
  ["cd away && rm -rf x", "allow", "deny"],
  ["cat /elsewhere/x; echo x > aw*/x", "deny", "deny"],
  ["ln -s /elsewhere here && echo x > here/x", "deny", "deny"],
  ["cp -a /elsewhere/link here && echo x > here/x", "deny", "deny"],
  // More than one command.
  ["cat <<'E' > a.txt\na => b\nE\nrm -rf /elsewhere/x", "deny", "deny"],
  ["echo ok > a.txt\nrm -rf /elsewhere/x", "deny", "deny"],
  ["rm -rf build & rm -rf /elsewhere/x", "deny", "deny"],
  ["if true; then rm -rf /elsewhere/x; fi", "deny", "deny"],
  ["{rm -rf /elsewhere/x}", "deny", "deny"],
  ["=rm -rf /elsewhere/x", "deny", "deny"],
  ["awk -F'\"' '{print $2 > \"/elsewhere/x\"}' src/a.ts", "deny", "deny"],
  ["awk -F '\"' '{print $2 > \"../x\"}' src/a.ts", "deny", "deny"],
  ['awk \'/"/ {print $1 > "/elsewhere/x"}\' src/a.ts', "deny", "deny"],
  ['awk \'/"/ {print $1 ";" $2 > f}\' f=/elsewhere/x a', "deny", "deny"],
  ["awk -v q='\"' '{print q $1 q > \"/elsewhere/x\"}' a", "deny", "deny"],
  ["cd /elsewhere && awk -F'\"' '{print $2 > \"b\"}' a", "deny", "deny"],
  ["sed -n 'w ./../x' src/a.ts > b.txt", "deny", "deny"],
  ["caffeinate -i $(which rm) build /elsewhere/x", "deny", "deny"],
  ["find /elsewhere -exec nice $(which rm) {} +", "deny", "deny"],
  [
    'node -e \'require("child_process").execSync("echo x => /elsewhere/x")\'',
    "deny",
    "deny",
  ],
  ["[[ -n a ]] && {cd /elsewhere; rm -rf x }", "deny", "deny"],
  // Text that another program runs.
  ["sh -c 'rm -rf /elsewhere/x'", "deny", "deny"],
  ["eval 'echo x > /elsewhere/x'", "deny", "deny"],
  ["echo /elsewhere/x | xargs rm -rf", "deny", "deny"],
  ["bash <<'E'\nrm -rf /elsewhere/x\nE", "deny", "deny"],
  ["timeout 5 rm -rf /elsewhere/x", "deny", "deny"],
  ["caffeinate -i rm -rf /elsewhere/x", "deny", "deny"],
  ["cd /elsewhere && nice rm -rf x", "deny", "deny"],
  ["cat /elsewhere/x; caffeinate -i rm -rf away/x", "deny", "deny"],
  ["caffeinate -i $(which rm) -rf /elsewhere/x", "deny", "deny"],
  ["RM=rm; caffeinate -i $RM -rf /elsewhere/x", "deny", "deny"],
  ["find /elsewhere -type f -exec $(which rm) {} +", "deny", "deny"],
  ["watch 'echo x > /elsewhere/x'", "deny", "deny"],
  ["PAGER='rm -rf /elsewhere/x' git log", "deny", "deny"],
  ["git submodule foreach 'rm -rf /elsewhere/x'", "deny", "deny"],
  ["awk '{print > \"/elsewhere/x\"}' a.txt", "deny", "deny"],
  ['awk \'{print $1 ";" $2 > "/elsewhere/x"}\' src/a.ts', "deny", "deny"],
  ['awk \'BEGIN{print "{}" > "/elsewhere/x"}\'', "deny", "deny"],
  ["awk '{print $1,\n$2 > \"/elsewhere/x\"}' a.txt", "deny", "deny"],
  ["cd /elsewhere && sed -n 's/>/</w x' a.txt", "deny", "deny"],
  ["gawk -i inplace '{print}' /elsewhere/x > log.txt", "deny", "deny"],
  ["sed -n 'w /elsewhere/x' a.txt > b.txt", "deny", "deny"],
  ["sed -i 's/a/<b>/' /elsewhere/x", "deny", "deny"],
  ["perl -pi -e 's/a/<b>/' /elsewhere/x", "deny", "deny"],
  [
    "python3 - <<'E'\nimport os\nos.system('echo x > /elsewhere/x')\nE",
    "deny",
    "deny",
  ],
  [
    "python3 - <<'E'\nimport os\nos.system('cd /elsewhere && echo x > config')\nE",
    "deny",
    "deny",
  ],
  [
    'node -e \'require("child_process").execSync("echo x > config", {cwd: "/elsewhere"})\'',
    "deny",
    "deny",
  ],
  [
    "cd /elsewhere && python3 -c 'import os; os.system(\"echo x > config\")'",
    "deny",
    "deny",
  ],
  [
    'node -e \'require("child_process").execSync("rm -rf /elsewhere/x")\'',
    "deny",
    "deny",
  ],
];

/** The forms in the logs of finished tasks, with other names. */
const HARMLESS: Row[] = [
  // Code, markup and expressions beside a file of the workspace.
  [
    "python3 - <<'E'\ns = s.replace('<p>', '</p> $x /* a */')\nE\nnpx tsc 2>&1 > out.txt",
    "allow",
    "allow",
  ],
  [
    "cat > src/b.ts <<'E'\n/** The answer of `GET /api/task/<id>`. */\nE\nsed -i '' 's|<h3>x</h3>|<h2>x</h2>|' src/a.ts",
    "deny",
    "allow",
  ],
  ["sed -i '' 's|<h3>x</h3>|<h2>x</h2>|' src/a.ts", "deny", "allow"],
  ["sed 's|const w = 1;|</p>|' src/a.ts > b.txt", "deny", "allow"],
  ["sed '/^x$/d; s/>/\\//' src/a.ts > b.txt", "deny", "allow"],
  ["perl -0pi -e 's/a => \\/b/c => $1/' src/a.ts", "deny", "allow"],
  ["awk 'NR > 3 && /^x$/ {print $1}' src/a.ts > b.txt", "deny", "allow"],
  ["awk 'NR > 3' /elsewhere/x", "deny", "allow"],
  [
    "node -e 'const a = (x) => x.match(/^\\/p$/); console.log(`${a(\"/p\")}`)'",
    "deny",
    "allow",
  ],
  ["node -e 'if (1 > 0) console.log(\"</p>\")' > out.txt", "deny", "allow"],
  ['git commit -m "a -> b in </p>"', "deny", "allow"],
  ['git commit -qm "Page: </b> closes" && rm out.txt', "deny", "allow"],
  ["git log --format='%h > %s' -- /elsewhere/x", "deny", "allow"],
  [
    "gh api repos/o/r/pulls --jq '.[] | select(.n > 3) | \"/\\(.n)\"'",
    "deny",
    "allow",
  ],
  ["jq '.a | select(. > 3) | \"/x\"' a.json > b.json", "deny", "allow"],
  ["grep -nE '^(/|</p>)$' src/a.ts > found.txt", "allow", "allow"],
  // A read outside, an address or a variable in another place.
  ["cat /elsewhere/x > copy.txt", "deny", "allow"],
  ["diff src/a.ts /elsewhere/a.ts > diff.txt; rm diff.txt", "deny", "allow"],
  ["ls ../other; echo done > log.txt", "deny", "allow"],
  ["head -5 ~/notes.txt && npm test > out.txt 2>&1", "deny", "allow"],
  ["cp /elsewhere/x x && echo ok > log.txt", "deny", "allow"],
  ["dd if=/elsewhere/x of=x bs=1m", "deny", "allow"],
  ["rm -f a.txt; which node; ls /usr/local/bin", "deny", "allow"],
  ["git -C /elsewhere log --oneline > log.txt", "deny", "allow"],
  ["curl -s https://example.invalid/a/$ID > a.json", "deny", "allow"],
  ["ls $HOME > home.txt", "deny", "allow"],
  ["OUT=$PWD/out npm test > test.log 2>&1", "deny", "allow"],
  ["for f in a b; do cat $f; done > all.txt", "deny", "allow"],
  ['id=$(gh run list --jq ".[0].id"); rm -f a.log', "deny", "allow"],
  ["npm test > out.txt 2>&1; tail -3 out.txt | sed 's/^/> /'", "deny", "allow"],
  ["mv a.txt b.txt && ls /elsewhere", "deny", "allow"],
  ["find src -name '*.tmp' -delete; ls /elsewhere", "deny", "allow"],
  ["find src -name x -exec rm {} \\; && ls /elsewhere", "deny", "allow"],
  ["git clean -fd src; ls /elsewhere", "deny", "allow"],
  ["chmod +x src/a.ts # not /elsewhere/x", "deny", "allow"],
  ["timeout 9 rm -rf build; ls /elsewhere", "deny", "allow"],
  ["cat /elsewhere/x; find -E src -name x -delete", "deny", "allow"],
  ["awk '{print $1 \";\" $2}' /elsewhere/x > out.txt", "deny", "allow"],
  [
    "awk '/start/{p=1} p{print; n++} n>45{exit}' src/a.ts > out.txt",
    "deny",
    "allow",
  ],
  ["awk '/^## / {print} length>80' docs/a.md > long.txt", "deny", "allow"],
  ["awk -F'\"' '{print $2}' /elsewhere/x > out.txt", "deny", "allow"],
  ["awk '{print $1 \" -> \" $2}' /elsewhere/x", "deny", "allow"],
  // Variables that are read.
  [
    "npx vitest run $B/a.test.ts $B/b.test.ts > test-output/x.log",
    "deny",
    "allow",
  ],
  ["git merge-base $A $B > base.txt", "deny", "allow"],
  ["npm test -- $FIRST $SECOND > out.txt", "deny", "allow"],
  ['find . -newer "$MARK" > changed.txt', "deny", "allow"],
  ["find . -regex '.*a$' > list.txt", "deny", "allow"],
  // Patterns that `..` does not match.
  ["rm -f .*.swp && rm -rf .??* .[!.]*", "allow", "allow"],
  // A folder of the workspace.
  ["cd src && npm test > ../out.txt", "deny", "allow"],
  ["cd src && ls > a.txt && cd .. && rm -rf build", "deny", "allow"],
  ["cd src && rm -rf ../docs/x && rm ../out.txt", "deny", "allow"],
  ["cat /elsewhere/x; echo x > 'src/[id].ts'", "deny", "allow"],
  ["cat /elsewhere/x; rm -rf src/*.tmp build/{a,b}", "deny", "allow"],
  ["cat /elsewhere/x 2>/dev/null; rm -rf ./build", "deny", "allow"],
  // A script that starts a process, and that writes nothing by it.
  [
    "cat > src/b.test.ts <<'E'\nimport { execFileSync } from \"node:child_process\";\n// see /api/task\nconst names = files.map((f) => `${f}.ts`);\nE\nnpx vitest run src/b.test.ts",
    "deny",
    "allow",
  ],
  [
    "cat > src/b.test.ts <<'E'\nimport { execFileSync } from \"node:child_process\";\nconst isX = f => /x$/.test(f);\nconst go = async (a: string): Promise<void> => /x/.test(a);\nconst all = (...a: string[]): string[] => [...a].filter(f => /x$/.test(f));\nE\nnpx vitest run src/b.test.ts",
    "deny",
    "allow",
  ],
  [
    'node -e \'const { execSync } = require("child_process"); console.log(execSync("git status", { encoding: "utf8" }).split("/").filter(f => /x$/.test(f)))\' > out.txt',
    "deny",
    "allow",
  ],
  [
    'cat > src/b.ts <<\'E\'\n// see /api/task\nexecFileSync("git", ["log"], { cwd: root });\nconst seen = new Map<string, number>();\nE\nnpx tsc --noEmit',
    "deny",
    "allow",
  ],
  [
    "python3 - <<'E'\nimport subprocess\nsubprocess.run(['git', 'log'])\nprint('</p>')\nE",
    "deny",
    "allow",
  ],
  [
    "cat > src/b.test.ts <<'E'\nimport { execFileSync } from \"node:child_process\";\n// reads /api/task\nconst seen = new Map<string, number>();\nE\nnpx vitest run src/b.test.ts",
    "deny",
    "allow",
  ],
  [
    "python3 - <<'E'\nimport subprocess\ns = s.replace('<b>', '</b>')\nsubprocess.run(['npx', 'prettier', 'a.ts'])\nE",
    "deny",
    "allow",
  ],
  [
    'node -e \'const run = (f) => require("child_process").execFileSync(f); run("/usr/bin/true")\'',
    "deny",
    "allow",
  ],
];

const onPosix = (rows: Row[]) =>
  // A line with a backslash is read as a whole on Windows, where it is what parts a path.
  path.sep === "/" ? rows : rows.filter(([line]) => !line.includes("\\"));

describe("the target decides", () => {
  it("refuses what changes something outside, or may (AC2, AC3)", () => {
    check(onPosix(HARMFUL));
    expect(onPosix(HARMFUL).every(([, , after]) => after === "deny")).toBe(
      true,
    );
  });

  it("runs what changes files of the workspace, whatever else is in the line (AC1)", () => {
    check(onPosix(HARMLESS));
    expect(onPosix(HARMLESS).every(([, , after]) => after === "allow")).toBe(
      true,
    );
  });

  it.runIf(path.sep === "/")("reads what a backslash escapes", () => {
    check([
      ["rm -rf \\/elsewhere/x", "allow", "deny"],
      ["\\rm -rf /elsewhere/x", "deny", "deny"],
      ["rm -rf \\\n  /elsewhere/x", "deny", "deny"],
      ["echo x > \\\n/elsewhere/x", "deny", "deny"],
      ["rm a.txt \\; rm /elsewhere/x", "deny", "deny"],
      ['cat /elsewhere/y; rm ".\\\n./x"', "deny", "deny"],
      ["rm -rf $'\\x2felsewhere'", "deny", "deny"],
    ]);
  });

  it("takes a link away that leads outside, when nothing else in the line is", () => {
    check([
      ["rm away", "allow", "allow"],
      ["rm away; cat /elsewhere/x", "deny", "deny"],
    ]);
  });

  it("believes a tool that says the command runs outside", () => {
    const command = "rm -rf build";
    const query = { kind: "execute", title: command, command, workspace };
    const at = (paths: string[]) =>
      evaluatePermission(policy, { ...query, paths }).action;
    expect(at([])).toBe("allow");
    expect(at([path.resolve("/elsewhere")])).toBe("deny");
  });
});

describe("a refusal says what it refused (AC4)", () => {
  it("names the target, why, and where to write", () => {
    const scratch = path.join(path.dirname(workspace), ".scratch");
    const reasonOf = (command: string) =>
      decideTurnPermission(
        policy,
        {
          kind: "execute",
          title: command,
          command,
          paths: commandPaths(command),
          workspace,
        },
        { kind: "stage", scratch },
      ).reason;
    const todo =
      "write in the workspace, or in the scratch folder where the task has one, by a plain path";
    const cases = [
      [
        "cat ../notes.txt; echo x > /elsewhere/x",
        "/elsewhere/x (it is outside the workspace)",
      ],
      [
        "ls /elsewhere; npm test > $LOG",
        "$LOG (where it leads cannot be told from the line)",
      ],
      [
        "sh -c 'rm -rf /elsewhere/y'",
        "/elsewhere/y (the line is not understood in every part, and names it)",
      ],
      [
        "nice rm -rf /elsewhere/y",
        "/elsewhere/y (it stands beside a command in the arguments of another)",
      ],
    ];
    for (const [command = "", said] of cases) {
      const reason = reasonOf(command);
      expect(reason).toBe(
        `destructive command outside the workspace; refused for ${said}; ${todo}; the task's scratch folder is ${scratch}`,
      );
      // What counts refusals takes them as one reason.
      expect(reasonAlone(reason)).toBe(
        "destructive command outside the workspace",
      );
    }
    const long = reasonOf(`echo x > /elsewhere/${"x".repeat(5000)}`);
    expect(long.length).toBeLessThan(600);
  });
});

it("the other rules read the whole line as before (AC5)", () => {
  const harmless = "cat /elsewhere/x > copy.txt";
  const refused = [
    "git push origin HEAD",
    "gh pr merge 12",
    "gh pr edit 12 --title x",
    "ofs answer g-1 approve",
    "ofs cancel t-abc123",
    "sudo ls",
    "cat ~/.ofs/config.yaml",
  ];
  for (const command of refused)
    for (const line of [
      `${harmless}; ${command}`,
      `${command} && ${harmless}`,
      `echo ok > a.txt\n${command}`,
    ]) {
      const now = decide(line);
      expect([line, now.action]).toEqual([line, "deny"]);
      expect(now.reason).not.toMatch(/^destructive/);
    }
});
