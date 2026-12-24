# Hello

The smallest plugin with one declaration of each kind: two events, one of them experimental, a
job and a view. It answers the end of a task with one observation, which the host keeps. The job
counts its greetings in its checkpoint and gives the view, on the factory's page, its text.
[`docs/plugins.md`](../../../docs/plugins.md) explains each part.

In a checkout of this repository, after `npm install`:

```sh
node examples/plugins/hello/build.mjs
ofs plugin link examples/plugins/hello
ofs plugin enable example.hello --factory <factory>
ofs plugin doctor example.hello
```

In a repository of your own, add `ofs-runtime` and `esbuild` as development dependencies.
