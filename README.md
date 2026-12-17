# mc0de-dependency-watch 1.0.0

Compare direct dependency declarations with local npm lock metadata.

Requires Node.js 18 or later. MIT. Run npm test in the extracted source directory.

    mc0de-dependency-watch ROOT [--json] [--quiet] [--output PATH]
    mc0de-dependency-watch --help
    mc0de-dependency-watch --version

Example from the extracted folder

    node mc0de-dependency-watch.cjs ./project --json

Use spaces between arguments. Quote paths with spaces. Prefix relative paths beginning with a dash with ./.
--quiet keeps final results. --json emits one object. --output requires a fresh path with an existing parent and creates JSON exclusively. Never use an existing file. A failed write can leave a partial file.

Exit 0 means complete without findings. Exit 2 indicates findings or incomplete coverage. Exit 1 indicates invalid arguments, fatal input or output failure. Check complete before interpreting an empty result. Numeric IDs preserve privacy at the cost of direct identification and can change between runs. Reports disclose counts and classifications. Keep reports and shell history private.


## Reading the report

Uses package.json and npm-shrinkwrap.json in preference to package-lock.json. Only lock versions 2 and 3 with a packages map are supported. IDs follow sorted direct names across dependencies, devDependencies and optionalDependencies. DW-001 means a missing installation entry, DW-002 a different root declaration, DW-003 a wildcard, latest, Git, HTTP or file source and DW-004 conflicting declarations. A missing matching optional entry increments optionalMissing. Spec comparisons are literal. No installed directory inspection, registry lookups, semver inference, licensing, vulnerability or freshness verdicts. Advisory and freshness checks are deferred.

Only explicitly scoped inputs are inspected. No general directory crawl is needed. Parsed inputs are bounded at 8 MiB each, 64 MiB total and 60 seconds. Missing required roots are fatal. Unreadable inputs or detected changes can make results incomplete. Files are opened with identity checks and no-follow where supported. Use stable filesystems. Hostile concurrent changes cannot all be prevented.


## Links

- Website: [mc0de.com](https://mc0de.com/)
- Source code: [github.com/ximoex/mc0de-dependency-watch](https://github.com/ximoex/mc0de-dependency-watch)
- npm: [npmjs.com/package/mc0de-dependency-watch](https://www.npmjs.com/package/mc0de-dependency-watch)

© 2026 mC0de. Released under the MIT License.
