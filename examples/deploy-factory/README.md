# deploy-factory: the newest release put to work, on one machine

A factory that puts each new release of a small web application to work, asks whether it is healthy, and goes
back when it is not. It needs no account anywhere: a release is a git tag, and the application runs on this
machine. What it does step by step, and how to use it for an application of yours, is in
[`docs/deploying.md`](../../docs/deploying.md).

## Two ways

| | `deploy/blue-green.mjs` | `deploy/restart.mjs` |
| --- | --- | --- |
| Copies that run | Two: the release, and the one before it | One |
| People meanwhile | Are served by the version before, and move once the new one is healthy | Are not served between the stop and the start |
| A release that does not come up | Nobody reached it | Nobody is served until the version before runs again |
| Going back | Moves people to the copy that still runs | Starts the version before |
| Needs | Memory for two copies, and a front (`deploy/front.mjs`, or a proxy you have) | Nothing |

`factory.yaml` uses the first. For the second, write `restart.mjs` for `blue-green.mjs` in its four `COMMAND`
lines.

| File | Whose it is |
| --- | --- |
| `deploy/loop.mjs` | The loop. It is the same file as this repository's own, and knows no application |
| `deploy/blue-green.mjs`, `deploy/restart.mjs`, `deploy/site.mjs`, `deploy/front.mjs` | The team's: write your own in their place |
| `app/server.mjs` | The application, for trying it. It stands in the root of its repository |

## To try it

The folder stands in the application's repository as `factory/`, and the application's `server.mjs` beside
it. The repository needs a remote named `origin`, which can be a folder of this machine:

```sh
git init --bare -b main shop.git
git clone shop.git shop
cp -R <this repository>/examples/deploy-factory shop/factory
mv shop/factory/app/server.mjs shop/server.mjs
cd shop
git add . && git commit -m "A shop" && git tag v0.1.0
git push origin main v0.1.0
ofs register factory --checkout example/demo-app="$PWD"
ofs start
```

Within a minute a task puts v0.1.0 to work, and http://127.0.0.1:8080/ says so. Change `server.mjs`, commit,
and push the tag v0.2.0 with it: the page changes. Let `/health` answer with the code 500 in v0.3.0: the page
stays on v0.2.0, and a task named "Repair v0.3.0" is started.

It runs on macOS and Linux. The application goes on when `ofs` stops; the files `*.pid` in `$OFS_HOME/site`
say in which processes. After a restart of the machine nothing starts it: put the release to
work by hand once, in the repository, with `OFS_HOME`, `SITE_PORT` and `RELEASE` set
(`node factory/deploy/blue-green.mjs put`), or let your system start it.
