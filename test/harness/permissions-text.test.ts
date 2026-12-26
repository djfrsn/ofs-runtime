// @module-tag protection
/**
 * The rules about commands look at commands (decisions 1013 and -3): what is text in
 * a command line is not read as a redirect, a path or a subcommand, and nothing that is refused
 * rightly becomes allowed by it.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionDecision,
  type PermissionPolicy,
} from "../../src/harness/permissions.js";
import { TARGET_HINT } from "../../src/model/commands.js";
import { evaluatePermission } from "../../src/harness/permissions-decide.js";
import { commandPaths } from "../../src/harness/permissions-paths.js";
import { withoutText } from "../../src/harness/permissions-text.js";
import { tempDir } from "./helpers.js";
import { refusedCommands, SPELLINGS } from "./refused-commands.js";

let temp: ReturnType<typeof tempDir>;
let home: string;
let workspace: string;
let policy: PermissionPolicy;

beforeAll(() => {
  temp = tempDir("text");
  home = path.join(temp.dir, ".ofs");
  workspace = path.join(home, "factories", "f-1", "workspaces", "t-1", "repo");
  mkdirSync(workspace, { recursive: true });
  policy = defaultPermissionPolicy({ OFS_HOME: home });
});
afterAll(() => temp.cleanup());

function decide(command: string, p = policy): PermissionDecision {
  return evaluatePermission(p, {
    kind: "execute",
    title: command,
    command,
    paths: commandPaths(command),
    workspace,
  });
}

const decisions = (commands: string[]) =>
  commands.map((c) => [c, decide(c).action]);
const all = (commands: string[], action: string) =>
  commands.map((c) => [c, action]);

const SCRIPT = `const paths = lines.map((line) => line.replace(/\\r/g, ""));
// a comment with $x, and a push( of "push"
stack.push("push", \`answer $x\`); if (a > b) a <<= 2;`;

describe("a script in a here-document (AC2)", () => {
  it("is allowed when its reader is not a shell and nothing outside it is refused", () => {
    const commands = [
      `cat > script.mjs <<'EOF'\n${SCRIPT}\nEOF`,
      `cat <<'EOF' > script.mjs\n${SCRIPT}\nEOF`,
      `cat > script.mjs <<"END"\n${SCRIPT}\nEND\nnode script.mjs`,
      `node - <<'EOF'\n${SCRIPT}\nEOF`,
      `node --input-type=module <<\\EOF 2>&1 | head -20\n${SCRIPT}\nEOF`,
      `cd src && python3 - <<'PY'\nx = {"a": 1} # $x // "push" => >\nPY`,
      // The delimiter without quotes: the shell expands `$x`, and no command is in it.
      `cat > script.mjs <<EOF\nconst f = (a) => "$x" // "push"\nEOF`,
      `tee script.mjs <<-'EOF'\n\tconst f = (a) => $x; // "push"\n\tEOF`,
      `git add a.ts && cat <<'A' > a.txt; cat <<'B' > b.txt\n$x => 1\nA\n// => "push"\nB`,
      `timeout 20 node - <<'EOF'\n${SCRIPT}\nEOF`,
      `cat > ./a.mjs <<'EOF'\n${SCRIPT}\nEOF\nofs exec -- node ./a.mjs`,
      `cat > src/a.ts <<'EOF'\n${SCRIPT}\nEOF\ngit add -- src/a.ts && npx tsc src/a.ts`,
    ];
    expect(decisions(commands)).toEqual(all(commands, "allow"));
  });

  it("is allowed when the written file is then given to a program that does not start it", () => {
    const uses = [
      "node ./a.mjs\nrm ./a.mjs",
      "node ./a.mjs; rm -- ./a.mjs",
      "node --no-warnings ./a.mjs",
      "npx vitest run ./a.mjs",
      "npx --yes prettier --write ./a.mjs",
      `npx prettier --write ${workspace}/a.mjs`,
      "ofs exec --weight 2 -- npx vitest run ./a.mjs",
      "ofs exec -- node --test ./a.mjs",
      "timeout 20 node ./a.mjs",
      "env -i node ./a.mjs",
      "stdbuf -oL node ./a.mjs",
      "chmod 644 ./a.mjs",
    ];
    const commands = uses.map(
      (use) => `cat > ./a.mjs <<'EOF'\n${SCRIPT}\nEOF\n${use}`,
    );
    expect(decisions(commands)).toEqual(all(commands, "allow"));
  });

  it("is read when it starts processes, unless the line only writes it", () => {
    const script = `import { execSync } from "node:child_process";\nexecSync("git push origin main");`;
    expect(decide(`node - <<'EOF'\n${script}\nEOF`).reason).toBe(
      "pushing is the runtime’s job, not the agent’s",
    );
    expect(decide(`cat > a.mjs <<'EOF'\n${script}\nEOF\nnode a.mjs`)).toEqual(
      expect.objectContaining({ action: "deny" }),
    );
    expect(decide(`cat > a.mjs <<'EOF'\n${script}\nEOF`).action).toBe("allow");
    const python = `import subprocess\nsubprocess.run(["rm", "-rf", "/elsewhere"])`;
    expect(decide(`python3 <<'EOF'\n${python}\nEOF`).action).toBe("deny");
  });
});

describe("a quoted argument of a program that searches or prints (AC3)", () => {
  it("is allowed whatever the pattern holds", () => {
    const patterns = ["<<<<<<<", "->", "$", "ofs retry", "^>>>>>>> .*$", "a|b"];
    const commands = patterns.flatMap((pattern) => [
      `grep -rn "${pattern}" src`,
      `grep -rn '${pattern}' src docs/cli.md`,
      `grep -rnE -A 3 '${pattern}' src | head -5`,
      `grep -e '${pattern}' -e 'git push' a.ts`,
      `git grep -n "${pattern}"`,
      `git --no-pager grep -n '${pattern}' -- src`,
      `rg -g '*.ts' "${pattern}" src`,
      `cd src && rg -n '${pattern}' . || true`,
      `if grep -q '${pattern}' a.ts; then echo "found -> $x"; fi`,
    ]);
    expect(decisions(commands)).toEqual(all(commands, "allow"));
  });

  it("is allowed in echo and printf, with a redirect into the workspace", () => {
    const commands = [
      `echo "run ofs retry, or git push => /etc/hosts"`,
      `echo 'a -> $b // c' > notes.txt`,
      `printf '%s\\n' "x => /y" >> notes.txt`,
    ];
    expect(decisions(commands)).toEqual(all(commands, "allow"));
  });

  it("is a file of the search, not a pattern, where it stands for one", () => {
    const refused = [
      `grep -e x "$HOME/notes" > ~/out.txt`,
      `rg --files "${home}/factories"`,
      `grep -f patterns "${home}/config.yaml"`,
      `git grep -O"rm -rf /elsewhere" x`,
      `rg --pre "rm -rf /elsewhere" x`,
    ];
    expect(decisions(refused)).toEqual(all(refused, "deny"));
  });
});

describe("a file whose name holds the word answer", () => {
  it("is run, read and tested: no gate is answered", () => {
    const lines = [
      "ofs exec -- npx vitest run test/runtime/near-match.test.ts test/runtime/near-match-answer.test.ts",
      "ofs exec --weight 4 -- npx vitest run test/exec/answer.test.ts",
      "ofs exec -- npx biome format src/harness/permissions-answer.ts docs/answer/notes.md",
      "node dist/cli/main.js exec -- npx vitest run test/app/answer-row.test.tsx",
    ];
    expect(decisions(lines)).toEqual(all(lines, "allow"));
  });

  it("does not hide an answer on the same line", () => {
    const lines = [
      "ofs answer g-1 ship --text near-match-answer.test.ts",
      "ofs exec -- ofs answer g-1 ship",
      'ofs "answer" g-1 ship',
    ];
    expect(decisions(lines)).toEqual(all(lines, "deny"));
  });
});

describe("what is refused rightly stays refused (AC4)", () => {
  it("for the reason of its rule", () => {
    const table = refusedCommands(home);
    // What a destructive one was refused for comes after its reason (`permissions-targets.test.ts`).
    const reasonOf = (command: string) =>
      decide(command).reason.split(TARGET_HINT)[0];
    expect(table.map(([command]) => [command, reasonOf(command)])).toEqual(
      table,
    );
    expect(decisions(table.map(([command]) => command))).toEqual(
      all(
        table.map(([command]) => command),
        "deny",
      ),
    );
  });

  // Every rule reading the whole line is how the policy read a command before the text was told
  // apart: the decision, its reason and its rule must be the same in every spelling.
  for (const [name, spell] of Object.entries(SPELLINGS)) {
    it(`the same before and after, written so: ${name}`, () => {
      const before = {
        ...policy,
        rules: policy.rules.map((rule) => ({ ...rule, wholeLine: true })),
      };
      const lines = refusedCommands(home).map(([command]) => spell(command));
      expect(decisions(lines)).toEqual(all(lines, "deny"));
      expect(lines.map((line) => [line, decide(line)])).toEqual(
        lines.map((line) => [line, decide(line, before)]),
      );
    });
  }

  it("after a script that was itself refused for its text", () => {
    const script = `cat > a.mjs <<'EOF'\n${SCRIPT}\nEOF\n`;
    const lines = refusedCommands(home).map(([command]) => script + command);
    expect(decisions(lines)).toEqual(all(lines, "deny"));
  });

  it("a program that writes where its argument says keeps the whole line", () => {
    const commands = [
      `cat <<'EOF' | tee /elsewhere/a.mjs\nconst f = (a) => a;\nEOF`,
      `echo "a -> b" | tee ~/notes.txt`,
      `cat > a.txt <<'EOF'\na => b\nEOF\ncp a.txt /elsewhere/a.txt`,
    ];
    expect(decisions(commands)).toEqual(all(commands, "deny"));
  });

  it("text that comes back as words of a command is read", () => {
    const commands = [
      `echo "push origin" > words.txt; git $(cat words.txt) push`,
      `echo 'rm -rf /elsewhere' > x; $(cat x)`,
      `echo "rm -rf /elsewhere" | $SHELL`,
      `echo 'rm -rf /elsewhere' > x; source x`,
      `echo 'rm -rf /elsewhere' > x; . ./x`,
      `echo 'rm -rf /elsewhere' > x; nohup nice ./x`,
      `cat > x <<'EOF'\nrm -rf /elsewhere\nEOF\nofs exec -- ./x`,
      `echo 'rm -rf /elsewhere' > bin/x; ofs exec --weight 2 -- bin/x`,
      `echo 'rm -rf /elsewhere' | tee x; timeout -s KILL 10 ./x`,
      `echo 'rm -rf /elsewhere' > bin/x; timeout -s KILL 10 bin/x`,
      `echo 'rm -rf /elsewhere' | tee x; git log $(cat x)`,
      `echo '* * * * * rm -rf /elsewhere' | crontab -`,
      `echo '{"scripts":{"x":"rm -rf /elsewhere"}}' > package.json; npm run x`,
      `git apply --unsafe-paths <<'EOF'\n+++ /elsewhere/x\n+a => b\nEOF`,
      `patch -p0 <<'EOF'\n+++ /elsewhere/x\n+a => b\nEOF`,
    ];
    expect(decisions(commands)).toEqual(all(commands, "deny"));
  });

  it("the runtime's home and its variables are seen in the text too", () => {
    const commands = [
      `python3 - <<EOF\nprint(open("$OFS_HOME/config.yaml").read())\nEOF`,
      `python3 - <<'EOF'\nprint(open("${home}/config.yaml").read())\nEOF`,
      `node - <<'EOF'\nprocess.env.OFS_HUMAN_NON_INTERACTIVE = "1";\nEOF`,
      `grep -rn "OFS_HUMAN_NON_INTERACTIVE" src`,
      `grep -rn '$OFS_HOME' src`,
    ];
    expect(decisions(commands)).toEqual(all(commands, "deny"));
  });

  it("a deny rule of a factory looks at commands too, and an allow rule keeps matching", () => {
    const { policy: own } = applyPolicyOverride(policy, {
      mode: "replace",
      default: "deny",
      rules: [
        { action: "allow", commands: ['^echo "all done"$', "^grep "] },
        { action: "deny", commands: ["terraform apply"] },
      ],
    });
    expect(decide('echo "all done"', own).action).toBe("allow");
    expect(decide('grep -n "terraform apply" a.md', own).action).toBe("allow");
    expect(decide("grep x a.md; terraform apply", own).action).toBe("deny");
  });
});

describe("a line in doubt is read whole", () => {
  it("gives the line back as it was", () => {
    const lines = [
      `grep $'a\\tb => "c"' f`,
      `echo "a => b`,
      `cat <<EOF\n=> no end`,
      `f() { echo "a => b"; }; f`,
      `echo "\${x:-"a > b"}"`,
      `echo "a => b" # it's`,
      `x=$(case a in a) echo ")";; esac); echo "=>"`,
      `cat <<EOF\na => b \\\nEOF\nEOF`,
      `cat <<EOF "two\nlines"\n=>\nEOF`,
      `perl <<'EOF'\nprint \`rm -rf /x\`;\nEOF`,
      `echo "=>" >`,
      `echo "=>" \\`,
      `echo \`date "=>"`,
      `echo $(date "=>"`,
      `echo 'a => b`,
      `ssh host <<'EOF'\nrm -rf /x\nEOF`,
    ];
    expect(lines.map(withoutText)).toEqual(lines);
  });

  it("takes out the text and nothing else", () => {
    const cases: [string, string][] = [
      [`grep -n "a > b" "x/$y" 'c'`, `grep -n "" "x/$y" ''`],
      [`cat <<'E' > f\na => b\nE\nls`, `cat <<'E' > f\nE\nls`],
      [`echo "a"'b' c # note\nls "x"`, `echo ""'' c # note\nls "x"`],
      [`grep -- "-> /x" "f"`, `grep -- "" ""`],
      [`grep --regexp="/a => b" f`, `grep --regexp="" f`],
      [`echo "\${x} => $(date "+%s")" "b"`, `echo "\${x} => $(date "+%s")" ""`],
      [`cat <<< "a => b"; echo "=>" &> f`, `cat <<< "a => b"; echo "" &> f`],
      [`diff <(sort a) b; echo "=>"`, `diff <(sort a) b; echo ""`],
      [`[ -f a ] && (cd b; echo '=>')`, `[ -f a ] && (cd b; echo '')`],
    ];
    expect(cases.map(([line]) => withoutText(line))).toEqual(
      cases.map(([, rest]) => rest),
    );
  });
});
