# Accessibility+ - Accessibility toolbar by Rank+ for EmDash

An accessibility toolbar for your EmDash site, with a generator for your accessibility statement. Visitors open the toolbar from a button on the page and adjust the site to the way they read, see and navigate.

Requires EmDash 1.8.0 or later.

## What visitors get

- **Navigation:** keyboard navigation, highlighting of hidden elements, smart navigation with number keys, a text reader and voice commands.
- **Contrast and color:** high, dark and light contrast, monochrome, low and high saturation, and four color-blindness filters.
- **Content:** text size, line, word and letter spacing, a readable font, page zoom, larger black or white cursor, stop animations, highlighted links and headings, image descriptions, bionic reading, a magnifier, a reading focus and a virtual keyboard.

Voice commands need a page that may use the microphone, and EmDash's default page headers do not allow it; where the browser can tell, the tool is then not shown. To allow it, have your site send its own `Permissions-Policy` header, for example from `src/middleware.ts`, with the value `camera=(), microphone=(self), geolocation=(), payment=()`. Your header replaces EmDash's default one, so keep the other restrictions in it.

The toolbar is in English, Hebrew, Arabic, Russian and German. It follows the language of the page, and is in English on pages in any other language.

## Install

```sh
npm install @rankplus/emdash-accessibility
```

Add the plugin to `plugins` in `astro.config.mjs`, next to the EmDash options you already have:

```js
import { defineConfig } from "astro/config";
import emdash from "emdash/astro";
import { accessibility } from "@rankplus/emdash-accessibility";

export default defineConfig({
	integrations: [
		emdash({
			// ...your database, storage and other options
			plugins: [accessibility()],
		}),
	],
});
```

This is a native plugin: it goes in `plugins`, and EmDash refuses it in `sandboxed`.

Build and deploy the site, open the plugin's **Accessibility** page in the admin, switch on **Enable toolbar** in the **Toolbar** tab and save. The toolbar is off until you do. Visitors see later changes to the settings on pages they load a minute or so after you save.

## Use one package

This toolbar comes in two packages: this npm package, and a plugin in EmDash's plugin directory. Use one of them.

If you are moving from the directory plugin to this package, uninstall the directory plugin, delete the snippet you pasted into your layout, then enter your settings again. They are not carried over.

## Layout components

EmDash adds plugin output to a page through three components, which your base layout must render: `EmDashHead`, `EmDashBodyStart` and `EmDashBodyEnd`. This plugin's script is printed by `EmDashBodyEnd`; on a page without it there is no toolbar. If your layout does not have them yet:

```astro
---
import { createPublicPageContext } from "emdash/page";
import { EmDashBodyEnd, EmDashBodyStart, EmDashHead } from "emdash/ui";

const { title } = Astro.props;
const page = createPublicPageContext({ Astro, kind: "custom", title });
---
<html lang="en">
	<head>
		<title>{title}</title>
		<EmDashHead page={page} />
	</head>
	<body>
		<EmDashBodyStart page={page} />
		<slot />
		<EmDashBodyEnd page={page} />
	</body>
</html>
```

The **Setup** tab shows when your pages last asked for the toolbar. If your site sends a Content Security Policy, it has to allow inline scripts and styles, `data:` images, and requests to the site itself. A site behind a login wall or HTTP authentication does not get the toolbar: the script asks for it without cookies or passwords.

## Settings

The settings screen is in English, Hebrew, Arabic, Russian and German. Only people who may manage plugins can open it.

| Setting | Default |
| --- | --- |
| Enable toolbar | Off |
| Main color | `#1a66e8` |
| Button position | Left |
| Reading & voice-command language | Automatic (page language) |
| Automatic form-field labels: form fields on your pages that have no label get one for screen readers, an `aria-label` made from their placeholder, title or name | On |
| Statement page address: the toolbar's link to your accessibility statement | Empty, no link |
| Tools: each one can be switched off | All on |

## Accessibility statement

The **Statement** tab writes an accessibility statement from your organization's name, contact email and phone, in several regional wordings and in any of the five languages. Copy the text into a page on your site, then enter that page's address in the **Toolbar** tab.

The text is a starting point, not legal advice. Read it and correct whatever does not match your site before you publish it.

## No legal guarantee

A toolbar helps visitors adjust a site; it does not repair the site's own code or content. Neither the toolbar nor the statement makes a site meet any law or standard.

## What the plugin can access

A sandboxed EmDash plugin runs in isolation. A native plugin does not: it runs inside your site's own server code, with everything that code can reach, including the database, the environment variables and the network. Install a native plugin only if you trust its publisher.

This plugin uses that position for two things:

- It adds one inline script to your public pages. That is what a sandboxed plugin cannot do, and the reason this package is a native one.
- It serves three routes. `config` and `toolbar` are public, because every visitor's page asks for them. They take no input but the page's language and the toolbar's version, and are cached. They return the toolbar's settings and texts, and its script and stylesheet. `admin` is the settings screen.

It declares one capability, `hooks.page-fragments:register`, which EmDash requires before a plugin may add a script to pages. It declares no allowed hosts. A capability is a declaration, not a barrier: EmDash does not isolate native code.

The plugin stores its settings, and the time a page last asked for the toolbar, in the storage EmDash gives each plugin. It has no dependencies of its own and runs nothing when it is installed.

## Privacy

- The plugin and the toolbar send no requests to other sites and do no tracking. The plugin asks EmDash for no access to your content.
- A visitor's choices stay in their own browser: in local storage, plus one cookie that remembers for 30 days that they turned the toolbar off.
- While you edit a page in place with EmDash's visual editing, the toolbar shows but remembers nothing.
- Reading aloud and voice commands use the browser's own speech services. Depending on the browser, these may process the text or the audio remotely.

## About Rank+

Made by [Rank+](https://www.rankplus.io/en/). Read more about [our accessibility toolbar](https://www.rankplus.io/en/tools/accessibility-plugin/).

Report a security problem through [our contact page](https://www.rankplus.io/en/contact/).

Source: <https://github.com/rankplusai/emdash-accessibility-npm>

## License

GPL-2.0-or-later. The full text is in the `LICENSE` file.
