# White-label Playground and fork configuration reference

A fork can launch visitors straight into its own Joomla component, with its own
deployment choices, branding and tools. Keep these files in a tracked `site/`
directory. The official JoomEngine build supplies the browser runtime and its
verified Joomla and PHP versions.

## Publish the working example

1. Fork this repository. In the fork, enable GitHub Actions and select **Settings → Pages → Build and deployment → Source → GitHub Actions**.
2. Under **Settings → Secrets and variables → Actions → Variables**, create the repository variable `PLAYGROUND_FORK_PAGES`. Choose `manual` to publish only when you run the fork workflow, or `true` to enable automatic updates as well.
3. From a local checkout of the fork, copy the example into a new `site/` directory and commit it to the default branch.

   ```sh
   cp -R examples/fork-site site
   git add site
   git commit -m "Set up the Field Notes Playground"
   git push
   ```

4. Open **Actions → Publish fork playground → Run workflow** on the default branch. Open the Pages URL from the deployment when the run finishes. GitHub Pages can serve the fork at its ordinary project URL, including the repository path.

| `PLAYGROUND_FORK_PAGES` in the fork | Publication behavior |
| --- | --- |
| Unset | The fork keeps its existing full source build, package refresh, validation and Pages publication. |
| `manual` | **Run workflow** composes the local site with the published JoomEngine engine. The fork retains that deployment until its next manual run. |
| `true` | In addition to manual runs, the fork checks for upstream publications every four hours and builds changes to `site/` on its default branch. Site pull requests validate without publishing. |

Both opt-in modes replace the fork's full source workflows. The official
JoomEngine repository always builds from source and publishes the shared engine.

The example opens Joomla's Articles manager with one field report ready to
edit. It uses PHP 8.4 and a single deployment. The header logo, colors and
footer belong to Field Notes. [Example profile and recipe](../examples/fork-site/)

## Choose what the fork owns

| File in your fork | Purpose |
| --- | --- |
| `site/playground.json` | Optional site name, branding, features, [toolbar layout](#choose-a-toolbar-layout), PHP version, startup and reset defaults, public URL and [Live settings](#configure-live-presentations). |
| `site/deploys/catalog.json` | Optional complete list of visible deployments, their order and defaults. Without it, the official catalog supplies the list. |
| `site/deploys/<id>.json` | Complete recipe for a listed ID. This takes precedence over the upstream recipe with that ID. |
| `site/assets/` | Brand images, favicon and assets referenced by the theme. |
| `site/theme.css` | Optional final stylesheet for the Playground interface. The Joomla site inside the frame uses its own template. |
| `site/downloads.json` | Choose [which extensions visitors can download](#offer-extension-downloads) and where their links appear. |
| `site/updates.json` | Opt into [stable extension updates and fork sync](#maintain-an-extension-demo). |
| `site/packages/<sha256>.zip` | Archived installers from successful validations. Keep their original bytes. |
| `site/acceptance.json` | Visible content to check in Joomla before and after Reset. |

To add your extension, edit the example recipe's `configuration.extensions`
to contain your released installer package URL and SHA-256 digest. Set
`configuration.initialPath` to the front-end or administrator page you want
visitors to see. The [Weblinks recipe](../deploys/weblinks.json) shows a
working combination of package and landing page. Set `prebuild` to `true`
at the recipe root to prepare and verify a site snapshot during the build.
See the [deployment guide](../deploys/README.md) for variants, CLI commands,
languages, sample content, menu items and templates.

The catalog's `default` is a listed deployment ID. Use `defaultsByJoomla` for
different defaults per Joomla major. To follow an official recipe, include its
entry in your catalog and leave its recipe file upstream. To own it, add the
complete recipe as `site/deploys/<id>.json`. Upstream package refreshes then
apply only to the inherited recipes. Leaving `languages` out of a custom
catalog inherits the upstream language package registry.

## Configure the visitor interface

Set `schemaVersion` to `1` in `site/playground.json`. Omitted features are on.
For a component-only presentation, the following profile hides both bars,
uses the catalog default and fixes PHP at 8.4.

```json
{
  "schemaVersion": 1,
  "features": {
    "header": false,
    "footer": false,
    "settings": false,
    "deployments": false,
    "phpVersion": false
  },
  "defaults": { "phpVersion": "8.4" }
}
```

| Key under `features` | What it controls |
| --- | --- |
| `header` | Top bar and its restore tab. Controls inside the bar also disappear. |
| `footer` | Bottom bar and its restore tab. About moves to an independent button. |
| `focusMode` | Hide/restore chrome controls and focus-mode URL overrides. Use header and footer for permanent visibility decisions. |
| `settings` | Quick settings drawer and its openers. |
| `activity` | Activity dock and technical error details. |
| `autoLaunch` | Automatic launch or resume at startup. Visitors can still launch manually. |
| `launchMedia` | Rocket illustration and playback during startup. |
| `deployments` | Preset selector, deployment editor, and configuration substitution through shared launch links. The catalog supplies the default. |
| `phpVersion` | PHP minor selector and shared-link PHP overrides. Pair with defaults.phpVersion for a fixed minor. |
| `joomlaVersion` | Joomla version selector and shared Joomla version overrides. The recipe must support the selected release. |
| `jcbVersion` | JCB package version selector and shared version overrides. A fork-owned recipe can pin its own installer. |
| `siteLanguage` | Joomla installation language control. Recipe languages still apply. |
| `editor` | JoomEngine Code and its refresh control. |
| `database` | Playground database viewer. Joomla still uses its database. |
| `mail` | Captured-mail viewer and its toolbar control. |
| `phpSettings` | PHP settings dialog and visitor configuration overrides. Set publisher-supplied PHP settings in the recipe. |
| `backups` | Backup creation and the Backups panel. |
| `savedSites` | Legacy saved-site listing and recovery control. This switch does not erase browser storage. |
| `upload` | Upload-site control for importing a portable site. |
| `download` | Site download dialog and backup download actions. |
| `share` | Share dialog and its launcher. |
| `live` | Present Live control and access to live presentations through this fork's viewer. |
| `navigation` | Site/Administrator navigation controls around the Joomla frame. |
| `credentials` | Administrator credentials dialog. Configure Joomla accounts and ACL in Joomla itself. |
| `lifecycle` | Reset, restart, close and repair controls. |
| `theme` | Visitor appearance switch. The two brand palettes still apply. |
| `interfaceLanguage` | Playground interface language selector. This is independent of the Joomla site language. |
| `repositoryLinks` | Header Fork and Star links. |
| `guides` | Footer agent and deployment guide links. |
| `credits` | Required. Omitting it or setting it to true keeps About available. Setting it to false fails validation. |

Set any optional feature key to `false` to disable it. Use
`defaults.phpVersion` alone to preselect a supported PHP minor while keeping
the selector available. Use it with `features.phpVersion: false` to fix that
version. Turning off `deployments` uses the catalog's default and prevents
URL parameters from substituting another recipe. These switches control the
Playground interface. Joomla permissions and the public JavaScript API have
their own behavior.

**About and credits** remain accessible when either or both bars are hidden.
Disabling the footer gives visitors a separate About button and moves the
Joomla affiliation and trademark notice into that dialog. The configuration
rejects `"credits": false`. About lists the upstream projects and their licenses.
The distribution includes the original `LICENSE`, `NOTICE` and dependency notices.
Keep About, its links and the notices usable when writing custom CSS. Fork
owners control the source and styles they distribute.

### Choose a toolbar layout

Forks keep the **classic** toolbar by default. This applies to source builds
and to sites that download the official engine, even when the fork has no
`site/playground.json`. Only source builds with `GITHUB_REPOSITORY` set to
`joomengine/playground` default to the **grouped** toolbar. Local builds with
no repository identity use the classic layout.

To opt in, merge `toolbarLayout` into the existing `defaults` object in
`site/playground.json` and rebuild the site.

```json
{
  "schemaVersion": 1,
  "defaults": { "toolbarLayout": "grouped" }
}
```

The grouped layout puts deployment actions under the site name, developer
tools under **Tools**, and presentation controls under **Share**. Existing
feature flags, branding, toolbar Reset and [extension downloads](#offer-extension-downloads)
still apply. If your stylesheet targets a button's parent or position, check it
after opting in because the group can change its parent. Use the button ID
and scope grouped styles in `site/theme.css` with `html[data-toolbar-layout="grouped"]`.
Set `toolbarLayout` to `"classic"` to switch back.

### Skip the countdown and put Reset site beside Admin

For a demo that starts immediately and keeps the toolbar visible, use this
profile in `site/playground.json`. If you already have a profile, merge the
two keys into its `defaults` object. Both default to `false`.

```json
{
  "schemaVersion": 1,
  "defaults": { "immediate": true, "toolbarReset": true }
}
```

- `immediate` skips the countdown when `features.autoLaunch` is enabled. Explicit launch options in the URL still take precedence. Use `?start=0` to inspect the setup before launching.
- `toolbarReset` moves the existing **Reset site** button beside **Admin** when `header`, `navigation` and `lifecycle` are enabled. Visitors can cancel or confirm to replace their local files and database with a fresh copy.

These settings require no custom JavaScript or workflow changes.

### Configure Live presentations

[Live presentations](live-presentations.md) are **off by default**. Publishing
from an engine with Live enabled does not enable it on your fork. The fork
discards the engine's Live endpoint and ICE settings. Share links are independent.

To enable Live on your fork, open **Settings → Secrets and variables → Actions
→ Variables**. Choose **New repository variable** for each of these settings.

1. Set `PLAYGROUND_LIVE_ENABLED` to `true`. An unset or empty variable means
   `false`, even when the site profile has `features.live: true`.
2. Set `PLAYGROUND_LIVE_ENDPOINT` to the HTTPS origin of your Live Worker,
   for example `https://live.example.org`. You can also explicitly select a
   shared service that allows your origin. Without a local endpoint the
   presentation button and viewer remain disabled.
3. Run **Actions → Publish fork playground → Run workflow**. Older forks must
   sync the fork publishing workflow and build scripts to pass these variables.

The presenter and viewer read the fork's own `config/live.json`. Confirm
that it matches the `live` section in `assets/manifest.json`. To turn Live
off, remove `PLAYGROUND_LIVE_ENABLED` or set it to `false` and republish.
This clears the endpoint and ICE list from the generated Live configuration.

The following switch in `site/playground.json` also disables both the
presenter and viewer, even when the repository variable is `true`.

```json
{
  "schemaVersion": 1,
  "features": { "live": false }
}
```

To host your own service, deploy the [Live Worker](../services/live-worker/).
For the Pages client, you can also set the endpoint in your fork's
`site/playground.json`. You still need `PLAYGROUND_LIVE_ENABLED=true`.
Allow the fork's Pages origin in the Worker's `ALLOWED_ORIGINS` when
restricting access. For a project at `https://example.github.io/demo/`, the
origin is `https://example.github.io`.

```json
{
  "schemaVersion": 1,
  "live": {
    "endpoint": "https://live.example.org",
    "iceServers": null
  }
}
```

Use an HTTPS origin without a path, query, fragment or credentials. Local
development also accepts HTTP on `localhost`, `127.0.0.1` and `[::1]`.
The browser opens its signaling WebSocket on that origin. To combine your
own STUN and TURN servers, leave `iceServers` at `null` and configure
`STUN_URLS`, `TURN_URLS` and the `TURN_SHARED_SECRET` secret on your Worker.

| `live.iceServers` | Connection behavior |
| --- | --- |
| Omitted | Request connection settings from the explicitly selected Worker. |
| `null` | Ask the signaling Worker for its ICE servers, including temporary TURN credentials when configured. |
| `[{"urls":"stun:stun.cloudflare.com:3478"}]` | Replace the Worker's list with public STUN only. Some networks require a TURN relay and cannot connect this way. Each entry may instead contain an array of STUN URLs under `urls`. |
| `[]` | Use only candidates available without STUN or TURN. Suitable for local testing. |

Keep TURN credentials and service keys in the Worker's secrets. The site
profile and build variables accept only public `stun:` URLs and reject
credential fields. A missing or invalid public configuration disables Live.

The build accepts three **public** Actions variables. A nonempty
endpoint or ICE list overrides the corresponding local profile setting. The
`features.live` opt-out always wins.

| Variable | Value |
| --- | --- |
| `PLAYGROUND_LIVE_ENABLED` | Only `true` opts in. The default is `false`. |
| `PLAYGROUND_LIVE_ENDPOINT` | Signaling service origin. An endpoint alone never enables Live. |
| `PLAYGROUND_LIVE_ICE_SERVERS` | JSON array as shown above, or the literal `null` to use the Worker. |

Scheduled fork checks detect changes to the resolved settings even when
both commits are unchanged.

### Offer extension downloads

Add `site/downloads.json` to offer public installers from the active deployment.
For example, a fork that includes the Weblinks recipe can use this file.

```json
{
  "placement": "both",
  "extensions": [
    { "deploy": "weblinks", "index": 0, "name": "Weblinks" }
  ]
}
```

Set `placement` to `toolbar`, `footer` or `both`. A hidden header or footer stays
hidden. Omit the file to disable extension links. The separate `features.download`
setting controls the full site export.

For each public package, set `deploy` to the recipe ID and `index` to its position
in `configuration.extensions`, starting at zero. Update the indexes if you reorder
the recipe. Leave out sample data, private packages and demo setup installers.
One matching entry gives visitors a **Download Weblinks** link. Several matching
entries open a single dialog with a ZIP link for each package in the listed order.
Each link goes straight to the publisher. A displayed demo version comes from
`site/updates.json`. Publishers that reuse a URL may serve a newer version.

The build uses the recipe's public HTTPS URL. If the recipe points to an archived
copy in `site/packages/`, add two fields to the entry. Set `url` to the publisher's
public download URL and `sha256` to the digest **in the demo recipe**. This override
applies only to that recipe digest. When an update replaces the package, the
new recipe's publisher URL takes over. Never include download keys or credentials.

## Change the branding

Set values under `brand` in the site profile. All fields are optional.

| Brand field | Use |
| --- | --- |
| `name`, `title`, `description`, `productLabel` | Product name, page title, page description and short header label. |
| `logo`, `favicon` | A local path such as `assets/logo.svg`. For separate logos use `logo.dark`, `logo.light` and descriptive `logo.alt` text. |
| `footer` | Company notice with optional `prefix`, `company`, `url`, `suffix` and `credit`. This is separate from the About credits. |
| `links` | `repository`, `deploymentGuide` and `agentGuide` URLs. Fork and Star use the configured repository. |
| `colors.dark`, `colors.light` | Maps of theme token names to hex colors, such as `gold`, `focus`, `header-start`, `header-end`, `panel`, `paper` and `ink`. |
| `translations` | Optional localized `name`, `title`, `productLabel` and `footer` text keyed by interface language code, such as `de`. |

For styling beyond colors, point CSS URLs in `site/theme.css` at paths
relative to that file. For example, `url("./assets/pattern.svg")` refers to
`site/assets/pattern.svg`.

## Hosting and updates

After the official Pages deployment passes its publication check, JoomEngine
publishes its tested distribution as `engine-<build-id>.tar.gz` and a matching
`.sha256` file together on an immutable [engine prerelease](https://github.com/joomengine/playground/releases) tagged `playground-engine-v1-<build-id>`.
The first fork build requires this publication to finish.

The fork reads the official build ID, downloads its archive, and verifies
the archive checksum and file inventory. This gives it the compiled WebAssembly
runtime, Joomla packages and version catalog from that build. A matching
prepared deployment reuses its verified upstream snapshot. For a new or
changed recipe with `prebuild: true`, the fork prepares and verifies its
own snapshot. Visitors load the finished distribution from the fork's site.

Automatic runs skip publication when the upstream build ID, fork commit,
public URL and resolved Live settings match the last deployment. A manual run rebuilds on demand. A failed
check during assembly leaves the previous site serving. The workflow only
publishes build outputs to Pages and leaves the fork's source history alone.

The fork workflow checks out the build tools for the selected upstream
publication and loads your fork's `site/` from its own checkout. If you
also maintain changes to the engine code outside `site/`, use the
[source build](../README.md#build-and-run-locally) to publish those changes.
Workflow changes themselves can be brought into the fork through a normal
GitHub fork sync.

Pages supplies the public URL automatically. For another HTTPS address,
set the top-level `publicUrl` to the actual base URL, including any project
subpath. For a custom Pages domain, also configure it in the fork's Pages
settings and point its DNS at GitHub Pages. Other static hosts can serve the
generated `dist/` directory using the [hosting instructions](../README.md#hosting-and-github-pages).

## Maintain an extension demo

Bring the shared workflows into the fork once by syncing the default branch
with `joomengine/playground:main`. Keep local changes in `site/`. Choose
`PLAYGROUND_FORK_PAGES=true` for automatic publication. The following two
files opt a demo into additional checks and updates. Existing sites without
these files keep their previous publication behavior.

### Choose the update sources

For a Joomla 6 Kunena demo, the first entry of
`site/deploys/kunena.json` installs Kunena 7.1.2. Its URL and SHA-256 stay
in the recipe. A second, local installer adds sample content. This
`site/updates.json` checks for upgrades to Kunena only.

```json
{
  "schemaVersion": 1,
  "sync": true,
  "extensions": [
    {
      "deploy": "kunena",
      "index": 0,
      "source": {
        "type": "github",
        "repository": "Kunena/Kunena-Forum",
        "asset": "pkg_kunena_v*.zip",
        "version": "7.1.2"
      }
    }
  ]
}
```

Each entry selects a local recipe by ID and a zero-based position in
`configuration.extensions`. Use a prebuilt recipe and record the installed
stable version. Keep indexes aligned when reordering installers. The updater
does not change variant-specific lists. Each source uses a numeric version
with two to four parts and one of the following types.

| Type | Additional source settings | Selection |
| --- | --- | --- |
| `github` | `repository` and `asset` with at most one wildcard | Latest stable release with one matching ZIP and GitHub SHA-256. For installable source trees use `"archive": true` in place of `asset`. |
| `joomla` | `url` of a Joomla updates XML document and `element` | Newest matching stable full ZIP for `joomla` (default `6`). Downloads use the feed origin unless `downloadOrigin` names a trusted alternative. |
| `manifest` | Optional `element` | Read a single HTTPS extension update server from the archived package's root XML, then apply the Joomla feed rules. |
| `download` | HTTPS `url` and exact `element`, such as `com_hikashop` | Read the version and component or package identity from the ZIP's root XML. Changed bytes alone never qualify as an upgrade. |

Use only public installers you may redistribute. Keep tokens and private
download links out of these files. Installer archives must fit the 95 MiB
limit. The manifest reader requires a single root extension manifest. For
an ambiguous ZIP or an unsupported feed, leave the pin in place and choose
a verified source before enabling upgrades.

### Test the actual demo

With immediate startup, Site navigation and toolbar Reset enabled, set
`configuration.initialPath` to an administrator URL with a component
`option`. Pick identifying text visible in each view. For example, save
the following as `site/acceptance.json`.

```json
{ "admin": "Kunena Forum: Dashboard", "site": "Welcome Mat" }
```

Chromium opens the configured component, switches to Site, confirms Reset
and checks the administrator again with a fresh site. Matching ignores case
and repeated whitespace. These checks run in a disposable browser. They
never reset a visitor's saved site. The existing selector and credit checks
also run for sites without an acceptance file.

### Archive, validate and publish

1. Run **Refresh fork extensions**. An automatic fork also checks daily at
   03:23 UTC and when its update or acceptance configuration changes. The
   first run archives the pinned versions before considering any upgrades.
   Matching ZIPs in `site/installer/` are reused. A changed vendor download
   can be recovered from the previous site's `assets/packages/` when the
   configured `publicUrl` still serves the exact digest.
2. The first successful archive commit stores the other installers in
   `site/packages/`, named by SHA-256. Future builds verify those files
   locally. The original vendor URL remains in the recipe for provenance.
   The official engine and its own build dependencies still require network
   access. Only packages selected by the recipe enter the fork build cache.
3. Subsequent checks propose newer stable versions in a disposable checkout.
   The runner verifies publisher hashes where provided, prepares and restores
   the Joomla snapshot, checks the public output and exercises the demo.
   A branch preview can produce a patch for inspection but cannot promote it.
   A temporary source timeout or retryable HTTP error produces a warning
   and retains that extension's verified archive until the next check.
   Invalid metadata, a bad checksum or a failed demo test blocks promotion.
4. Only the default branch can promote a passing patch. A separate job checks
   the patch digest, file paths and ZIP contents, then pushes only if the base
   is still current and requests **Publish fork playground**. Allow the built-in
   token Contents and Actions write access for this job. A failed candidate
   leaves the previous pins and published site intact. To roll back a later
   upgrade, revert its update commit, update the source selection if needed
   and run the publishing workflow. Earlier ZIPs remain in Git.

For a local preview, run `node scripts/fork-packages.mjs prepare` in a clean
fork checkout with Node, Git and Info-ZIP installed. Inspect the resulting
files before committing. To fill the engine's verified download cache, run
`node scripts/fork-packages.mjs seed` from its root with
`PLAYGROUND_SITE_DIR` set to the absolute path of the fork's `site/`.

### Keep the source branch current

**Sync fork with Playground** checks upstream every four hours at minute 17
when `sync` is true in an automatic fork. The variable `PLAYGROUND_FORK_SYNC`
overrides the file. Set it to `true` to opt in independently or `false` to
disable scheduled merges. Manual dispatch explicitly requests a sync.
The merge must preserve the complete `site/` tree and match upstream everywhere
else. A conflict, local change outside that directory or concurrent push
stops the update. Review the difference and sync manually in that case.
Ordinary changes use the built-in token. For changes under `.github/workflows/`,
provide a repository-scoped `PLAYGROUND_SYNC_TOKEN` secret with Contents and
Workflows write access or perform that sync manually. The next publishing
check picks up the updated commit.

## File names, precedence and deployment recipes

Start at the root of the fork. The example directory is a template; the build reads the tracked directory named exactly `site/`. The following is its complete input layout for the Field Notes example, with the optional stylesheet shown as well.

```text
site/
  playground.json
  theme.css
  assets/
    field-notes.svg
  deploys/
    catalog.json
    field-notes.json
```

All of these inputs are optional. A branding-only fork needs no deployment files. A recipe-only fork needs no site profile. JSON files use ordinary JSON syntax, including quoted keys and real booleans. Use regular files inside the directory. Symlinks fail validation. Treat these files, including all copied assets, as public.

| Desired result | What to commit |
| --- | --- |
| Follow the complete official preset list and all recipe updates | Omit `site/deploys/`. |
| Change one official recipe and follow the rest | Copy that recipe from `deploys/` into `site/deploys/` under its original filename. Edit the local copy. Leave the catalog absent. |
| Show only selected official presets | Write a local catalog listing their descriptors. Omit their local recipe files. Newly introduced official presets stay out of this menu. |
| Mix an inherited preset and an independent recipe | List both in the local catalog. Supply a local JSON recipe only for the one the fork owns. |
| Restore upstream behavior | Remove the corresponding local override and rebuild. For a local-only recipe, remove its catalog entry too and choose a valid remaining default. |

The catalog requires `schemaVersion: 1`, a `default` ID and an ordered `deploys` array containing 1–100 distinct entries. Use 1–64 lowercase ASCII letters, digits or hyphens for each ID, beginning with a letter or digit. Three values must agree. For ID `field-notes`, the descriptor has `"file": "./field-notes.json"`, the file is named `field-notes.json`, and its root contains `"id": "field-notes"`. Adding a file alone does not add it to the menu. Catalog titles and descriptions label the menu; use consistent wording in the recipe and its descriptor. A local catalog owns its ordering and per-major defaults. Its optional `languages` registry replaces the inherited registry as a whole.

To **own an extension deployment**, use the [complete Field Notes recipe](../examples/fork-site/deploys/field-notes.json) for an independent site, or copy the [Weblinks recipe](../deploys/weblinks.json) for a site with a packaged extension. Put the released HTTPS ZIP URL and its SHA-256 in the extension entry; obtain the digest from the actual installer with `sha256sum`. Update the URL and digest together when releasing your next version. Set `initialPath` to the Joomla route you want visitors to open. A fork that pins JCB can retain its own package version and checksum while the official catalog advances.

| Recipe field | Role |
| --- | --- |
| `schemaVersion`, `id`, `title`, `description` | Format version, stable identity, human-readable name and optional explanatory text. |
| `joomla`, `requirements` | Supported Joomla majors and constraints such as PHP compatibility, JCB requirements and major-version fallbacks. |
| `configuration` | Shared installation settings. Supply the site name and landing route, packages, startup commands, languages, content, menus, template, overlays and PHP settings as needed. |
| `variants` | Joomla-major-specific configuration. Put settings or packages that differ between Joomla releases under their major key. |
| `prebuild`, `snapshot` | Request a prepared copy or declare a compatible existing snapshot. The builder generates snapshot references for prepared recipes. |

The [catalog schema](../deploys/catalog.schema.json) and [recipe schema](../deploys/schema.json) give the exact nested properties, types and allowed values. The [deployment guide](../deploys/README.md) covers command arguments, language tags, menus, templates, content and snapshot semantics. The [deployment document schema](../deploys/document.schema.json) describes the separate format used by the visitor editor for import and sharing. Start a repository recipe from the recipe schema.

## Exact site-profile and branding conventions

The supported top-level keys in `site/playground.json` are `schemaVersion`, `publicUrl`, `brand`, `features`, `defaults` and [`live`](#configure-live-presentations). Use schema version 1. Unknown profile keys and unknown feature names fail the build. Each optional feature takes a JSON boolean. Under `defaults`, `immediate` and `toolbarReset` take JSON booleans, [`toolbarLayout`](#choose-a-toolbar-layout) accepts `"classic"` or `"grouped"`, and `phpVersion` takes a **string** such as `"8.4"`. Choose a minor shipped by the engine and compatible with the default deployment. Joomla-major defaults belong in the deployment catalog.

- **Identity.** Setting `brand.name` without a logo produces a text wordmark. The title falls back to the name; set `brand.title` for a different browser-tab title. Set `productLabel` for the short label beside the wordmark and `description` for the HTML description.
- **Images.** A single logo string works for both themes. In the object form, a single supplied light or dark asset also covers both themes. Image paths start with `assets/`, relative to `site/`; match filename case exactly. Supported extensions are `.svg`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif` and `.ico`. The favicon accepts the same local path convention.
- **Publisher notice.** Providing `brand.footer` replaces the publisher line with the supplied fields in the order `prefix`, `company`, `suffix`, `credit`. Supply `company` when using `url`. The independent Joomla affiliation, project list and license notices remain available.
- **Links.** Use absolute HTTP or HTTPS links without embedded credentials. Set `links.repository` to the repository home page; the fork link adds `/fork`. Set either guide URL independently.
- **Translations.** Use a base value for every field you translate. Language-specific values may replace `name`, `title`, `productLabel` and any footer text field. Assets and URLs are shared. Supported keys are `en`, `af`, `de`, `fr`, `it`, `es`, `zh-CN`, `nl`, `he`, `el`, `ar`, `pt`, `ru`, `ja`, `ko`, `hi`, `bn`, `tr`, `id` and `uk`.
- **Colors.** Each light/dark map accepts the following keys without the CSS `--` prefix. Values use hex notation with 3, 4, 6 or 8 digits after `#`. Omitted tokens inherit the engine theme. The custom stylesheet loads after the core and generated brand styles.

| Theme area | Supported tokens |
| --- | --- |
| Surfaces and text | `canvas`, `ink`, `muted`, `line`, `panel`, `paper`, `shadow` |
| Accents and feedback | `gold`, `gold-bright`, `focus`, `danger`, `error-bg`, `success` |
| Controls | `control`, `control-border`, `hover`, `code-border`, `button-bg`, `button-hover`, `button-ink` |
| Shell and launch scene | `header-start`, `header-end`, `footer-start`, `footer-end`, `scene-start`, `scene-end`, `scene-glow` |

For example, this complete profile changes the publisher line, translates its credit and overrides just one color in each theme. It can be used without any local images or recipes.

```json
{
  "schemaVersion": 1,
  "brand": {
    "name": "Field Notes",
    "footer": { "company": "Field Notes", "credit": "Community edition" },
    "translations": { "de": { "footer": { "credit": "Gemeinschaftsausgabe" } } },
    "colors": { "dark": { "focus": "#9ae4cc" }, "light": { "focus": "#16634f" } }
  }
}
```

## Verify and troubleshoot a fork

From the repository root, the following checks exercise the configuration reader, fork composition, brand rendering, deployment staging and engine archive verification. They use local fixtures and do not publish anything.

```sh
npm ci --ignore-scripts
node --test test/site-build.test.mjs test/site-brand.test.mjs test/deploy-build.test.mjs test/fork-engine.test.mjs test/live-config.test.mjs
```

To verify **your own site**, run the fork workflow with your tracked files. Inspect the selected preset, PHP version and landing route in a fresh browser session. Switch between light and dark themes, change the interface language, and open About. For a fixed-deployment site, open a link requesting a different preset and confirm that the site still offers its configured default. Verify an existing saved site separately from a fresh launch.

| Symptom | Where to look |
| --- | --- |
| Official appearance or preset list appears | Check that the files are committed on the branch being published and that the path is `site/playground.json` or `site/deploys/catalog.json`. Editing only `examples/` leaves the live inputs untouched. |
| Missing recipe, identity mismatch or incompatible runtime | Compare the descriptor ID, filename, recipe ID, per-major defaults and requirements with the available Joomla/PHP pairs. |
| Package verification fails | Check the release ZIP and compute its digest again. A replacement ZIP at an old URL needs its own reviewed hash. |
| Image works locally but disappears on Pages | Verify exact case, the tracked asset path, the page’s project subpath and the separate light-mode logo. Use relative asset references. |
| Fork workflow skips or no scheduled publication runs | Check the repository variable, workflow enablement, default branch and Pages source. Use manual dispatch to force a build. Automatic checks skip an already-published source commit and engine build ID. |
| Engine archive unavailable | Check the official Pages run and its downstream-engine publication job. The official site can be live before the matching archive finishes uploading. Run the fork workflow again once the release asset is available. |
| A site customization must be reverted | Revert its configuration commit in the fork and republish. Automatic mode follows the currently published upstream engine; reverting a site commit rolls back the site inputs. |

### Discovery for agents and maintainers

For a request to “brand”, “white-label”, “customize a fork” or “build an extension demo”, inspect the fork's existing `site/` first. Change the smallest applicable input from the ownership table. Preserve its other recipes and settings. Read the matching source schema before producing nested deployment JSON. Keep build outputs under `dist/` generated. Published profiles are public; keep credentials out of the site directory.

For implementation-level questions, the [site build](../scripts/site-build.mjs) resolves the profile and deployment URL, [recipe staging](../scripts/deploys.mjs) selects and verifies packages, the [brand renderer](../scripts/site-brand.mjs) validates publisher fields, and the [feature registry](../src/site-features.mjs) defines optional and required controls. The [fork workflow](../.github/workflows/fork-pages.yml) specifies triggers and publication permissions. When adding a future required action, register it as required and give visitors an accessible entry point even when both bars are hidden. The About control demonstrates that pattern.
