# Golden slice

The reference slice that new features copy. It builds slice 1 of [`sliced-feature-spec.md`](../sliced-feature-spec.md): the bulk-discount rule in a domain module, a handler that calls it, and a test.

| File                                         | Role    |
| -------------------------------------------- | ------- |
| `docs/examples/sliced-feature-spec.md`       | spec    |
| `docs/examples/golden-slice/domain.ts`       | domain  |
| `docs/examples/golden-slice/handler.ts`      | handler |
| `packages/harness/test/golden-slice.test.ts` | test    |

Copy the structure, not the content: the rule lives once in the domain file, the handler imports it, and the tests are named after the criteria.

A project that copies the template replaces this example with its own first real slice: it points the `## Golden slice` lines in `AGENTS.md` at the new files, then deletes this folder and its test. `checkGoldenSlice()` checks that every listed file exists and that the spec passes the slice check.
