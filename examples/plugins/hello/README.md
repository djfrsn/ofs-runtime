# Hello

The smallest plugin with one declaration of each kind: an event, a job and a view.
[`docs/plugins.md`](../../../docs/plugins.md) explains each part.

In a checkout of this repository, after `npm install`:

```sh
node examples/plugins/hello/build.mjs
ofs plugin link examples/plugins/hello
ofs plugin enable example.hello --factory <factory>
ofs plugin doctor example.hello
```

In a repository of your own, add `ofs-runtime` and `esbuild` as development dependencies.
