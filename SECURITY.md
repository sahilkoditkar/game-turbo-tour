# Security

Turbo Tour is a static site: no server code, no accounts, no analytics, no third-party requests. What there is to protect is the player's browser and their save.

## Reporting a problem

Please use GitHub's private reporting (the repository's **Security** tab → **Report a vulnerability**) rather than a public issue.

## What is in place

- **Content Security Policy** on every page: scripts run only from this site (plus one import map, allowed by its hash), nothing can be sent or loaded from anywhere else, and no `<base>`, form post or plug-in is allowed. Inline *styles* are allowed, because the menus use them.
- **Escaping.** Every name that reaches the page as HTML (players, gamepads, anything from a save) goes through `esc()` in `src/dom.js`.
- **Saves are untrusted input.** `src/save.js` rebuilds a save field by field: numbers in range, ids from the game's own lists, short strings, unknown keys dropped. The same code reads localStorage, an imported file and pasted text. Files over 256 KB are refused.
- **Supply chain.** The only dependency is Three.js r170, kept in `vendor/`. `three.module.min.js` is byte for byte the file in the `three@0.170.0` npm package; `tests/site.test.mjs` checks its SHA-256.
- **Workflows** run with the least permission that works.

## Known limits

- `frame-ancestors` can't be set from a `<meta>` tag and GitHub Pages doesn't let a project send headers, so other sites can put the game in a frame.
- GitHub Pages serves every project of an account from one origin, so another project page of the same account could read this game's save.
- The workflows use version tags for GitHub's own actions, not commit hashes.
