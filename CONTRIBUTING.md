# Working on Shelfworn together

One page, for people and for their agents. Small things are welcome, and so are questions: open an issue.

## Who looks after what

| Area | Where | Who |
| --- | --- | --- |
| The Orca plugin ([#87](https://github.com/icacerescai/shelfworn/pull/87)) | `orca/` | [Wabull](https://github.com/Wabull) |
| iOS | nothing yet | open |
| All the rest | `src/`, `server/`, `desktop/`, `web/`, `android/`, `tools/`, `test/`, `docs/` | [icacerescai](https://github.com/icacerescai) |

Whoever looks after an area decides how it is. In the area of another, suggest: a small pull request, or a branch to take from, commit by commit. When a change needs something in two areas, say so in the pull request before going on.

## How a change goes in

1. Start from today's `main`, and bring the branch up to date with it before asking for a look: `git fetch origin`, then `git rebase origin/main`.
2. One pull request does one thing, and is small enough to be read in one go. What can wait goes in the next one.
3. Import from `src/` and `server/`; never copy them. If something there does not serve your area, propose the change there, in its own pull request.
4. What plays from a streaming service goes apart, in its own pull request, and never mixed with playing local files.
5. A bug gets a check that fails first, then the repair, and the check stays.
6. Fill in the template. Say what you checked and what you did not: both are useful.

`main` takes changes only through a pull request, with the check `all` in green. It is the answer of all the others.

Never put in a commit, a picture or a log: keys, music, covers or books of anybody, or the names of the folders of your PC. Use made-up ones. Something about security goes [in private](SECURITY.md), not in an issue nor in a pull request.

## The licence

What you contribute comes in under the licence of Shelfworn, the [GPL, version 3 or later](LICENSE) (`GPL-3.0-or-later`), and stays yours. By contributing you also give this permission:

> As an additional permission under section 7 of the GNU General Public License, version 3, I allow anyone to distribute Shelfworn with my contribution in it through app stores, such as Apple's App Store and Google Play, even where the terms of the store add conditions that the GPL does not allow.

It covers only what you contribute and have the right to give, not the code of others or the libraries. In everything else the GPL stays as it is, and section 7 lets whoever passes on a copy take this permission out of it.

## What to run

It needs Node 24. The tools that use a browser look for Chrome where Windows installs it. [How to run it and build it](docs/building.md).

```
npm install
npm run changed    # while you work: types, style, tests and the page, in two minutes
npm run check      # types, style and tests: for every change
```

GitHub runs that for every pull request, with `node tools/reader/book-security.mjs`, and also what its files can break. The updates over a published version and the app on Android run only when their own files change, and with everything else on `main`. A pull request into a version's branch (`icacerescai/shelfworn-054`, `-055` and so on) runs only short cases of the parts its files touch, and everything runs once after it is merged. To know which part that is:

```
git diff --name-only --no-renames origin/main...HEAD | node tools/what-changed.mjs
```

| It says | Run here before asking for a look |
| --- | --- |
| `page` | `node tools/page-checks.mjs` and the part you touched: `keys`, `symbols`, `looks`, `rule` and `rule-phone` (what is on the screen, by [how it looks](docs/look.md)), `hand`, `zoom`, `mouse`, `signature`, `away`, `trouble`, `more`, `settings`, `bar`, `shelves`, `folders`, `shuffle`, `reading`, `memory` or `asleep`. What each one runs, and how to add a check, is in [that file](tools/page-checks.mjs) |
| `program` | `node tools/controller-first.mjs` and `node tools/controller-electron.mjs` |
| `site` | `npm run web`, then `node web/tools/smoke.mjs` |
| `upgrade` | leave it to GitHub: it installs and updates the program |
| `android` | `npm run android:web` and `node tools/android.mjs`; for its Kotlin, from `android/`, `./gradlew :app:assembleDebug :app:lintDebug :app:testDebugUnitTest` |

For `orca/`, the commands are in its own README, which comes with #87.

## For agents

All of the above is for you too. Besides:

- Stay in the area you were given. If you need a file of another, ask whoever sent you.
- Do not merge, tag, publish a version, or write in issues and pull requests in the name of a person unless that person asked for it.
- Say what you ran and what came out, and tell it apart from what you only read.
