// Root config: repo-wide format, lint and staged passes, and the aggregate
// tasks. Each package's own vite.config.ts holds its pack and test config.

import effect from "@enfect/oxlint";
import { recommended as effectTsgo } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";
import eslintPluginSvelte from "eslint-plugin-svelte";

// eslint-plugin-svelte's `recommended` rules. oxlint lints only the `<script>`
// blocks, so its template rules never fire.
const svelteRecommended = Object.assign(
  {},
  ...eslintPluginSvelte.configs.recommended.flatMap((config) =>
    config.name === "svelte:recommended:rules" ? [config.rules] : [],
  ),
);

export default defineConfig({
  // oxfmt cannot format `.svelte`, so Svelte files go through lint alone.
  staged: {
    "*.{js,ts,css,json,md}": "effect-tsgo vp check --fix",
    "*.svelte": "effect-tsgo vp lint --fix",
  },

  run: {
    cache: true,
    tasks: {
      // The API reference the Pages workflow publishes. Examples are
      // rendered but not compiled (`tscExecutable: "true"` in docgen.json).
      docgen: {
        command: "echo 'docgen: every package documented'",
        dependsOn: [
          "@thomasfosterau/effect-svelte#docgen",
          "@thomasfosterau/effect-sveltekit#docgen",
        ],
        cache: false,
      },
      // The packages are named explicitly: a `from: "dependencies"` edge does
      // not traverse the workspace root's own devDependencies.
      check: {
        command: "echo 'check: every type gate green'",
        dependsOn: [
          "@thomasfosterau/effect-svelte#check",
          "@thomasfosterau/effect-sveltekit#check",
        ],
        cache: false,
      },
      ci: {
        command:
          "effect-tsgo vp check && vp run check && vp run -r test:unit && vp run -r build && vp run bundle:budgets && pnpm audit --audit-level high",
        cache: false,
      },
      // The `latest` CI leg: only what runs on Node, so the Node-independent
      // gates run once (create's docs/testing.md).
      "ci:node": {
        command: "vp run -r test:unit && vp run -r build",
        cache: false,
      },
      // What each public entry costs an app, against bundle-budgets.json:
      // fails when one outgrows its budget or stops tree-shaking. `-- --write`
      // resets the budgets to today's sizes plus 10%.
      "bundle:budgets": {
        command: "node scripts/bundle-budgets.ts",
        dependsOn: [
          "@thomasfosterau/effect-svelte#build",
          "@thomasfosterau/effect-sveltekit#build",
        ],
        cache: false,
      },
      // One Istanbul map over every package, which `fallow audit` reads.
      "test:coverage": {
        command: "vp test run --coverage",
        cache: false,
      },
      fallow: {
        command: "vp exec fallow --summary",
        cache: false,
      },
      // Run by the pre-commit hook.
      "fallow:audit": {
        command: "vp exec fallow audit --base origin/trunk --quiet",
        dependsOn: ["test:coverage"],
        cache: false,
      },
      // alchemy.run.ts, the repository's GitHub settings. Owner-run: it needs
      // an admin GitHub token and the state store's Cloudflare credentials.
      "github:plan": { command: "alchemy plan alchemy.run.ts --stage github", cache: false },
      "github:deploy": { command: "alchemy deploy alchemy.run.ts --stage github", cache: false },
      "changeset:version": {
        command: "changeset version && vp fmt && pnpm install --lockfile-only",
        cache: false,
      },
      // The release job's publish script (.github/workflows/release.yml),
      // after both builds: pnpm publishes each public package whose version
      // is not on npm yet, under OIDC trusted publishing; then `changeset
      // git-tag` tags each version not tagged yet and reports the tags to
      // `changesets/action` through `CHANGESETS_OUTPUT`, which pushes them
      // and creates the GitHub releases. Uncached, so it sees the full
      // environment (the OIDC request variables included); a failed publish
      // stops before tagging.
      release: {
        command: [
          "vp pm publish -r --access public --no-git-checks -- --ignore-scripts",
          "changeset git-tag",
        ],
        dependsOn: [
          "@thomasfosterau/effect-svelte#build",
          "@thomasfosterau/effect-sveltekit#build",
        ],
        cache: false,
      },
      "release:tag": {
        command: "changeset git-tag",
        cache: false,
      },
      // What `release` would publish, without publishing or tagging.
      "release:dry-run": {
        command: "vp pm publish -r --access public --dry-run --no-git-checks -- --ignore-scripts",
        dependsOn: [
          "@thomasfosterau/effect-svelte#build",
          "@thomasfosterau/effect-sveltekit#build",
        ],
        cache: false,
      },
    },
  },

  /** `vp check` (Oxlint), plus `vp lint` on its own. */
  lint: {
    ignorePatterns: ["**/dist/**", "**/coverage/**", "**/node_modules/**"],
    // `@effect/tsgo`'s preset adds Effect's own type-aware diagnostics
    // (`effecttsgo/floating-effect`, `missing-layer-context`, ...) on top of
    // `@enfect/oxlint`'s rules; the language-service plugin stays editor-only.
    extends: [effectTsgo, effect.configs.recommended],
    // oxlint's built-in plugins beyond its defaults (`import`, `promise`,
    // `vitest`), so `correctness`, `perf` and `suspicious` cover them too.
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "promise", "vitest"],
    categories: {
      correctness: "error",
      perf: "error",
      suspicious: "error",
    },
    rules: {
      // `_tag` is Effect's discriminant (tagged errors, `Data.TaggedEnum`,
      // `Exit`, `Cause` reasons), which tests and error mappers read.
      "eslint/no-underscore-dangle": ["error", { allow: ["_tag"] }],
      // `SvelteRuntime` and `SvelteKitRuntime` are published static-only
      // namespaces; turning them into modules would break every consumer.
      "typescript/no-extraneous-class": ["error", { allowStaticOnly: true }],
      // A React-only rule matching calls by name; effect-svelte's own rune
      // hook is named `useEffect`. Apps that call the hook need the same line.
      "effect/avoid-react-hooks": "off",
      // `@effect/vitest` and `effect/unstable/*` are used deliberately here.
      "effecttsgo/unstable-api-usage": "off",
      // This library sits at dynamic boundaries (SvelteKit request/response,
      // browser APIs, network, devalue serialisation) where `unknown` in the
      // error and requirements channels is the correct type, not a mistake.
      // The runtime explicitly narrows at each edge; a blanket rule produces
      // 136 findings, nearly all intentional.
      "effecttsgo/any-unknown-in-error-context": "off",
      // The `Schema.TaggedError<T>()` pattern without a brand is used
      // throughout; adding `{ readonly brand: unique symbol }` as a second
      // type argument changes the public API of every error class. The
      // structural typing is acceptable within this codebase.
      "effecttsgo/schema-class-missing-brand": "off",
      // `Schema.Number` is used deliberately where non-finite values are
      // acceptable or where the schema mirrors an external format that
      // permits them. Switching to `Schema.Finite` would change runtime
      // behaviour for existing consumers.
      "effecttsgo/schema-number": "off",
      // Exported zero-argument functions returning Effects or Streams
      // (`invalidateAll()`, `page()`, `beforeNavigate()`, ...) are a
      // deliberate API shape: each call creates a fresh Effect/Stream,
      // which matters for Streams that register callbacks and Effects that
      // capture context. Converting them to direct values would be a
      // breaking API change for every consumer.
      "effecttsgo/lazy-effect": "off",
      // The adapter's handler factory returns an inner Effect.gen from an
      // outer one (Effect<Effect<...>>), applies Effect.orDie at each
      // level where a failure is truly fatal, bridges fiber cancellation
      // to a web Request via a manual AbortController, and fire-and-forget
      // cleanup with Effect.tryPromise + Effect.ignore. Each pattern is
      // deliberate; the rules' suggested rewrites would change behaviour.
      "effecttsgo/return-effect-in-gen": "off",
      "effecttsgo/redundant-or-die": "off",
      "effecttsgo/abort-controller-in-effect": "off",
      // Boundary layers (deserialize, translateError, request runtime)
      // intentionally surface `unknown` errors from external sources —
      // SvelteKit's deserialize, thrown values from translateError. The
      // catch callbacks pass the raw value through; narrowing it would
      // lose information the caller needs.
      "effecttsgo/unknown-in-effect-catch": "off",
      // The request runtime uses Effect.catch with a conditional fail
      // passthrough because the condition and the fallback both need the
      // caught value; Effect.catchIf would split the logic across two
      // callbacks and obscure the flow.
      "effecttsgo/catch-conditional-refail-to-catch-if": "off",
      // ApiClient.ts, EnvConfig.ts and SvelteKitRuntime.ts are application
      // entry points that compose and provide layers — exactly the pattern
      // strict-effect-provide exists to allow.
      "effecttsgo/strict-effect-provide": "off",
      // Effect.flatMap with a zero-parameter callback is used where the
      // sequencing reads more naturally than Effect.andThen.
      "effecttsgo/flat-map-ignored-param-to-and-then": "off",
      "vite-plus/prefer-vite-plus-imports": "error",
      ...svelteRecommended,
      // The suites assert through their own helpers (`expectFailsWith`,
      // `expectFailure`, ...) as well as `expect` / `assert`.
      "vitest/expect-expect": [
        "error",
        {
          assertFunctionNames: ["expect", "expect*", "assert", "assert.*"],
          additionalTestBlockFunctions: ["it.effect", "it.effect.each", "it.live", "it.live.each"],
        },
      ],
      // `@effect/vitest`'s testers are test blocks too.
      "vitest/no-standalone-expect": [
        "error",
        {
          additionalTestBlockFunctions: ["it.effect", "it.effect.each", "it.live", "it.live.each"],
        },
      ],
    },
    overrides: [
      // `ScopedAtom.make` defines a scoped atom, not a service; the rule matches
      // the `make` name alone.
      {
        files: ["packages/svelte/tests/dom/ParityScopedParent.svelte"],
        rules: { "effect/no-service-constructor-imports": "off" },
      },
      {
        files: [
          "scripts/bundle-budgets.ts",
          "scripts/pure-calls.ts",
          "scripts/verify-release-artifact.ts",
        ],
        rules: {
          "effect/avoid-direct-json": "off",
          "effect/avoid-native-fetch": "off",
          "effect/avoid-native-object-helpers": "off",
          "effect/avoid-node-imports": "off",
          "effect/avoid-process-env": "off",
          "effect/avoid-sync-fs": "off",
          "effect/avoid-try-catch": "off",
          "effect/avoid-untagged-errors": "off",
          "effect/casting-awareness": "off",
          "effect/imperative-loops": "off",
          "effect/no-length-comparison": "off",
          "effect/no-runtime-typeof": "off",
          "effect/no-unsafe-dictionary-type": "off",
          "effect/prefer-array-match": "off",
          "effect/prefer-effect-is": "off",
          "effect/prefer-option-over-null": "off",
          "effect/use-command-executor-service": "off",
          "effect/use-console-service": "off",
          "effect/use-filesystem-service": "off",
          "effect/use-path-service": "off",
          "typescript/no-unsafe-type-assertion": "off",
        },
      },
      // Test files intentionally provide layers, use `Effect.tryPromise`
      // without a catch (the error type is irrelevant to what the test
      // asserts), leave Effects unyielded in assertion setup, place
      // Promises in the success channel when testing boundary behaviour,
      // and use compact Effect.gen / decoder / sync patterns that favour
      // test readability over the style rules' preferences.
      {
        files: ["packages/*/tests/**", "packages/*/tests/**/*.ts"],
        rules: {
          "effecttsgo/strict-effect-provide": "off",
          "effecttsgo/effect-try-without-catch": "off",
          "effecttsgo/floating-effect": "off",
          "effecttsgo/promise-in-effect-success": "off",
          "effecttsgo/missing-return-yield-star": "off",
          "effecttsgo/unnecessary-effect-gen": "off",
          "effecttsgo/prefer-typed-schema-decoder": "off",
          "effecttsgo/sync-to-succeed": "off",
          "effecttsgo/schema-sync-in-effect": "off",
          "effecttsgo/effect-succeed-with-undefined": "off",
        },
      },
      // The fallback signatures of the `Forms` type-level tests: each exists
      // to accept what the real signature rejects — explicit type arguments
      // (`deserialize<string, undefined>()`), or a handlers object of any type,
      // interface-typed and misspelt keys included — so the test can assert
      // the rejection as a type instead of an expect-error directive. A type
      // argument can only be accepted by a type parameter, and nothing in a
      // fallback relates to it, so these parameters are single-use by design.
      {
        files: ["packages/sveltekit/tests/client/fixtures/rejected-calls.ts"],
        rules: {
          "typescript/no-unnecessary-type-parameters": "off",
        },
      },
      // `Transportable` models what SvelteKit's devalue wire carries, and an
      // app's load data spells absence as `null` / `undefined`: the type and
      // its tests have to name them to accept them.
      {
        files: [
          "packages/sveltekit/src/Transportable.ts",
          "packages/sveltekit/tests/transportable-types.test.ts",
        ],
        rules: { "effect/prefer-option-over-null": "off" },
      },
      // The runtime edge. These packages are a runtime boundary: Svelte
      // (constructors, `$effect` teardowns) and SvelteKit (loads, actions,
      // endpoints, hooks, `use:enhance` and navigation callbacks) call in
      // through Promise / callback APIs, so something must run the caller's
      // Effect when no runtime was supplied. These two modules are the only
      // place that happens; every other file, tests included, has the rule on.
      {
        files: ["packages/svelte/src/internal/run.ts", "packages/sveltekit/src/internal/run.ts"],
        rules: { "effect/effect-run-in-body": "off" },
      },
      // Boundaries on external specifiers; boundaries between this repo's own
      // files are fallow zones in .fallowrc.json.
      {
        files: ["packages/svelte/src/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["@sveltejs/kit", "@sveltejs/kit/**", "$app/**", "$env/**"],
                  message:
                    "effect-svelte must work in a plain Svelte app: SvelteKit belongs in effect-sveltekit.",
                },
              ],
            },
          ],
        },
      },
      // effect-sveltekit's code runs on server and client alike except under
      // `./server`, `./client`, `./Adapter`, `./adapter/*` and the build hooks: a `$app/*`
      // VALUE import there would break whichever side lacks it (a type-only
      // import is erased, so it is allowed), and `$env/*` / `node:` never
      // resolve on the client.
      {
        files: ["packages/sveltekit/src/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["$app/**"],
                  allowTypeImports: true,
                  message:
                    "A `$app/*` value import belongs under ./server (`$app/server`) or ./client (`$app/navigation`, `$app/state`, `$app/forms`); the root entry is universal.",
                },
                {
                  group: ["$env/**"],
                  message:
                    "Take configuration as an argument (`sveltekitConfig`); `$env/*` is the app's.",
                },
                {
                  group: ["node:*"],
                  message:
                    "Node-only code belongs under ./Adapter and ./adapter/*; the root entry is universal.",
                },
              ],
            },
          ],
        },
      },
      {
        // The server and client entries may reach their own `$app/*` modules.
        files: [
          "packages/sveltekit/src/server/**",
          "packages/sveltekit/src/client/**",
          "packages/sveltekit/src/internal/app-state.ts",
          "packages/sveltekit/src/internal/enhance.ts",
          "packages/sveltekit/src/internal/navigation-events.ts",
        ],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["$env/**"],
                  message:
                    "Take configuration as an argument (`sveltekitConfig`); `$env/*` is the app's.",
                },
                {
                  group: ["node:*"],
                  message: "Node-only code belongs under ./Adapter and ./adapter/*.",
                },
              ],
            },
          ],
        },
      },
      {
        // Node-only entries: the adapter (build hook + production server) and
        // the Vite plugin.
        files: [
          "packages/sveltekit/src/Adapter.ts",
          "packages/sveltekit/src/adapter/**",
          "packages/sveltekit/src/Vite.ts",
        ],
        rules: {
          "no-restricted-imports": "off",
        },
      },
      // Type assertions are errors everywhere (`effect/casting-awareness`,
      // `typescript/no-unsafe-type-assertion`) except in this one module.
      // Cannot apply there: it holds effect-sveltekit's narrowings that
      // neither the compiler nor a runtime check can verify (an Effect's or a
      // layer's phantom requirements at the generated-code and
      // request-context boundaries, conditional types on a signature's own
      // type parameters, SvelteKit's per-validator overloads, the translator
      // that returns an `ActionFailure`, a catalogue keyed by `_tag`). Each is
      // one documented function with a `// SAFETY:` comment; a new one has to
      // be added to that file, with its reason.
      {
        files: ["packages/sveltekit/src/internal/unchecked.ts"],
        rules: {
          "effect/casting-awareness": "off",
          "typescript/no-unsafe-type-assertion": "off",
          "effecttsgo/unsafe-effect-type-assertion": "off",
        },
      },
      // Cannot apply: the rule bans the `node:http` import outright, taking it
      // for an outbound request (its fix is `HttpClient`). `adapter/Serve.ts`
      // starts the production HTTP SERVER, and every `NodeHttpServer`
      // constructor in `@effect/platform-node` (`layer`, `layerConfig`,
      // `layerServer`, `make`) takes the `node:http` server factory as its
      // first argument: `createServer` has to be imported from somewhere.
      {
        files: ["packages/sveltekit/src/adapter/Serve.ts"],
        rules: { "effect/use-http-client-service": "off" },
      },
    ],
    // `typeCheck` stays off: tsrs reports the Effect plugin's diagnostics
    // (`unstableApiUsage`, ...) bypassing their tsconfig severity. The `check`
    // tasks (patched native `tsc6` / svelte-check) are the type gate and
    // report them at the configured severity; svelte-check also remains the
    // only gate that reads `.svelte` files.
    options: {
      typeAware: true,
      typeCheck: false,
      denyWarnings: true,
    },
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
      {
        name: "svelte",
        specifier: "eslint-plugin-svelte",
      },
    ],
  },

  /** `vp check` (Oxfmt) */
  fmt: {
    // CHANGELOG.md is written by `changeset version`.
    ignorePatterns: ["**/dist/**", "**/coverage/**", "**/CHANGELOG.md"],
  },

  test: {
    projects: ["packages/*/vite.config.ts"],
    coverage: {
      provider: "istanbul",
      reporter: ["text-summary", "json-summary", "json"],
      reportsDirectory: "./coverage",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["**/*.d.ts"],
    },
  },
});
