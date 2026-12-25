# Accessibility+ - Accessibility toolbar by Rank+ for EmDash: the npm package

An accessibility toolbar for EmDash sites, with a generator for an accessibility statement. Visitors open the toolbar from a button on the page and adjust the site to the way they read, see and navigate.

The toolbar comes in two packages, each with its own source repository:

- **This repository** holds the npm package `@rankplus/emdash-accessibility`, for developers. It is a native EmDash plugin: it runs in the site's own server code. What it does and how to install it: [`native/README.md`](native/README.md).
- [`emdash-accessibility-directory`](https://github.com/rankplusai/emdash-accessibility-directory) holds the plugin for EmDash's plugin directory, which runs in EmDash's sandbox.

A site uses one of them.

## What is where

| Folder | What it holds |
| --- | --- |
| `native/` | The npm package. |
| `core/` | The code both packages share. It is the same in both repositories. |
| `website-accessibility-by-rankplus/` | The files the toolbar is generated from: its script, styles, markup and translations. |

The published package carries the toolbar's script and styles minified. This is their readable source: `website-accessibility-by-rankplus/assets/` and `core/shell/shell.js`.

## Build and test

It is developed with Node.js 24 and npm 11.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

The build writes `native/dist/`. `npm pack --dry-run` in `native/` lists what the package holds.

After a change in `website-accessibility-by-rankplus/`, run `npm run wp`, which needs PHP 7.4 or later, and then the tests. It writes `core/wp-render.json`, from which the other commands generate the toolbar's markup and texts.

## Security

Report a security problem through [our contact page](https://www.rankplus.io/en/contact/), not in a public issue.

## License

GPL-2.0-or-later. The full text is in [`LICENSE`](LICENSE).

Made by [Rank+](https://www.rankplus.io/).
