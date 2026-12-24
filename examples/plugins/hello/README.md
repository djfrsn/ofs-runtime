# Hello

The smallest plugin with one declaration of each kind: two events, one of them experimental, a
setting, a job, a view and two measures. It answers the end of a task with one observation, which the
host keeps, and with a value of each measure: a count, and whether the task completed. While a task
waits at a gate the second is "not known yet". The two are the tab Greetings of Metrics.
The job counts its greetings in its checkpoint, reads back how many observations are kept, and gives
the view, on the factory's page, its text. The setting is the word it greets with.
[`docs/plugins.md`](../../../docs/plugins.md) explains each part.

In a checkout of this repository, after `npm install`:

```sh
node examples/plugins/hello/build.mjs
ofs plugin link examples/plugins/hello
ofs plugin enable example.hello --factory <factory>
ofs plugin doctor example.hello
ofs plugin set example.hello greeting "good morning" --factory <factory>
```

In a repository of your own, add `ofs-runtime` and `esbuild` as development dependencies.
