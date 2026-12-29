# JoomEngine Playground

Build Joomla extensions with **Joomla Component Builder (JCB)** in your browser.
JCB is the development engine at the heart of JoomEngine. JoomEngine's PHP-WASM
int64 distribution, built on Sean Morris's runtime, and a real MariaDB WebAssembly
database run the site. The playground assembles released 64-bit PHP builds,
the MariaDB bridge, and a separately compiled native PDO extension into
a static site. PHP requests and SQL execute in browser workers.

The deployment address is **https://playground.joomengine.org/**. The default
deploy opens the **JCB dashboard on Joomla 6 with PHP 8.4**. JCB is also the
default on Joomla 5; **JCB + MCP** remains an optional Joomla 6 deployment. Select
**Joomla only** to start without additional extensions. Rocket is the compact,
multilingual interface around the running Joomla site.

**JoomEngine Code** adds a lazy-loaded browser IDE for that same site: native
editor groups, project files and language services, docked/floating/detached
layouts, reviewed AI changes and PHP debugging of actual Joomla requests.
See the [user guide](docs/joomengine-code-user-guide.md), current
[experience roadmap](docs/roadmap/implementation-roadmap.md), and historical
[implementation checkpoints](docs/joomengine-code-checkpoints.md). Named AI API
presets, custom/local endpoints and scoped context are implemented; the
[AI validation record](docs/roadmap/ai-validation.md) distinguishes protocol tests
from outstanding real-service browser checks. Local editing and debugging do not
require AI credentials.

The **DB** action opens [Adminer](docs/database-user-guide.md) against the same
running database. Code and DB alternate in the embedded workspace, with separate
left/right/bottom, floating, full-width and detached layouts. Adminer loads on
demand and adds about 435 KiB of staged PHP/UI assets (about 246 KiB gzipped),
without another PHP or database engine.

The **Mail** action, immediately after DB, opens the running site's local inbox.
Its badge shows the total captured message count and hides at zero. Ordinary PHP
`mail()`, PHPMailer Sendmail and Joomla/JCB's default mail transport are captured
in session memory, with text, isolated HTML, raw source and original `.eml`
downloads. See [local mail capture](docs/mail-capture.md) for transport limits,
inbox lifetime and the API.

[Browser compatibility](docs/browser-compatibility.md) checks isolation before
starting the runtime and automatically tries a controlled `require-corp` fallback
when normal isolation is unavailable. PHP requests, package downloads and
compatibility-mode images use the [shared HTTP transport](docs/network.md).
Browser isolation does not require a network verification step.

For an agent-oriented introduction to configuring a site, working with JCB,
testing extensions and exporting results, see the canonical [Playground agent guide in JoomEngine Skills](https://github.com/joomengine/skills/blob/main/testing/playground/README.md).

## White-label Playground for your extension

Publish a fork under your own name with your logo, colors, footer and Joomla deployment recipes. Choose which Playground controls visitors see, or open directly into one component with a fixed PHP version. Your fork can reuse JoomEngine’s tested engine and receive updates automatically while keeping its configuration in `site/`. [White-label setup and complete override reference](docs/fork-playground.md)

## Upstream foundations and credits

This project builds directly on the work of these maintainers and contributors:

- **[Joomla](https://github.com/joomla/joomla-cms)** provides the CMS and its
  installation, extension management, and console interfaces.
- **[Joomla Component Builder](https://github.com/joomengine/Joomla-Component-Builder)**
  is JoomEngine’s core development tool and default deployment.
- **[PHP/phpdbg](https://github.com/php/php-src)** supplies PHP and its debugger;
  JoomEngine Code uses the int64 distribution's `php-dbg-wasm` runtime with a small,
  reproducibly compiled HTTP/debugging bridge.
- **[MariaDB](https://github.com/MariaDB/server)** provides the database engine.
- **[joomengine/php-wasm-int64](https://github.com/joomengine/php-wasm-int64)**
  provides PHP 8.3–8.5 with native 64-bit PHP integers, matching extensions,
  and the configured headers used to build Playground's native adapters.
- **[seanmorris/php-wasm](https://github.com/seanmorris/php-wasm)** — Sean Morris
  and the project’s contributors provide the PHP runtime, CGI implementation,
  filesystem, asynchronous JavaScript integration, and loadable extension
  support underlying JoomEngine's int64 distribution.
- **[JoomEngine MariaDB WASM Bridge](https://github.com/joomengine/mariadb-wasm-bridge)**
  provides the database worker, persistence, host protocol, native PDO driver,
  and adapter for the upstream PHP runtime.
- **[shyim/lite4mariadb](https://github.com/shyim/lite4mariadb)** makes the MariaDB
  engine available to the bridge as WebAssembly.
- **Microsoft [VS Code](https://github.com/microsoft/vscode) and
  [Monaco](https://github.com/microsoft/monaco-editor)** provide the editor and
  workbench foundations. **[CodinGame](https://github.com/CodinGame/monaco-vscode-api)**
  provides their browser integration. JoomEngine Code retains the exact shipped
  licenses, source notices and dependency inventory.
- **[Adminer](https://github.com/vrana/adminer)** provides the database interface
  for browsing tables, inspecting schemas and running SQL through the active
  site's existing PHP and MariaDB runtimes.
- **[emscripten-core/emscripten](https://github.com/emscripten-core/emscripten)** —
  The Emscripten maintainers and contributors provide the compiler toolchain and
  runtime facilities that make PHP, native extensions, and MariaDB available in
  WebAssembly.

Thank you to these communities for the engineering and maintenance this project
relies on. Their licenses and notices remain with the distributed assets; see
[NOTICE](NOTICE).

Joomla also maintains an [official Joomla Playground](https://joomla-projects.github.io/joomla-playground/)
([source](https://github.com/joomla-projects/joomla-playground/)).
JoomEngine Playground was developed independently and is not based on that
project's codebase. It uses a different PHP runtime and database architecture,
with its upstream foundations credited separately above.

## What is assembled

The browser loads the released int64 `php-cgi-wasm` runtime and its matching
extensions. A small
`pdo_mariadb_wasm` module registers PDO’s `mysql` driver. Its asynchronous adapter
passes database operations to the MariaDB bridge. The playground service worker
routes site requests to a dedicated PHP worker and adds the isolation headers
needed by the threaded MariaDB engine.

The native build compiles the PDO, cURL, Sodium and phpdbg HTTP/debugging bridges
against the selected int64 release's configured PHP headers. Fileinfo is already
included in that runtime and supplies MIME detection with its embedded magic database.
cURL uses Sean Morris’s [php-wasm-curl](https://github.com/seanmorris/php-wasm-curl)
to connect PHP’s `ext/curl` to the host’s Fetch API. The implementation
is pinned to [6085917954da9682c32ebcbea27a626d2308381b](https://github.com/seanmorris/php-wasm-curl/tree/6085917954da9682c32ebcbea27a626d2308381b)
with the local `native/curl-network.patch` connecting its Fetch calls to the shared
HTTP transport, and loaded alongside the matching int64 PHP runtime. Sodium uses the official
libsodium 1.0.22 release and Web Crypto for its random source. A checksum-verified
JavaScript CGI adapter preserves binary request bodies, uses indexed input reads
for large uploads, and waits for preloaded files before starting or restoring PHP.
Playground uses the released int64 PHP WebAssembly binary unchanged.
The distributed `.so`
files are WebAssembly extensions for these specific upstream builds, not native
Linux PHP modules.

The supported catalog is:

| Joomla distribution | Available PHP builds |
| --- | --- |
| Current stable Joomla 5 | Compatible lines in `versions.json` |
| Current stable Joomla 6 | Compatible lines in `versions.json` |

The daily package refresh advances each stable baseline from the official Joomla
full installer and release SHA-256. The default follows its existing major.
Saved sites retain exact earlier versions through their recorded compatibility
and archive digests. Each new baseline must pass the same native, browser and
prepared snapshot checks before publication.

Every new build, including pull-request validation, resolves the latest published
stable JoomEngine int64 release once. New PHP runtime releases therefore flow into
subsequent builds without updating a committed version or source hash. The selected
release's manifests provide the exact PHP patch versions, matching extension
headers and source provenance. All later steps use that same verified selection.
If preparation fails on `main`, the build can reverify the complete PHP release
recorded after a successful Pages smoke test. Without a verified release it stops.
See the [runtime release policy](docs/mail-capture.md#runtime-release-policy).

[versions.json](versions.json) defines the supported PHP lines and default
selection; the generated runtime manifest records their exact build identities.

## Current and forward version selection

Choose Joomla, JCB and PHP, then launch. The selected Joomla and JCB packages are
fetched automatically from the Playground's own static assets and installed inside
the browser. Choosing a version records the choice; it does not open a ZIP download
or upload dialog. Custom extension URLs use Joomla's downloader through the
shared HTTP transport and its configured fallback.

The selectors show **Current stable** first, **Nightly builds** next and
**Upcoming releases** last. Joomla choices cover majors 5, 6 and 7: one latest
stable per major, the current nightly for each active development line, and the
newest alpha, beta or RC for each future release. Joomla 4 and historical releases
are excluded. JCB uses the same current-and-forward policy for major 5 onwards and
follows the selected Joomla major. Joomla 7 can use JCB 6 for forward testing while
JCB 7 is unavailable; this pairing is experimental. A previously selected archive
that falls outside the current list appears separately as **Saved version**.
Reopening it preserves the installed site rather than upgrading it.

At build time, discovery follows Joomla's official
[next patch](https://update.joomla.org/core/nightlies/next_patch_list.xml),
[next minor](https://update.joomla.org/core/nightlies/next_minor_list.xml) and
[next major](https://update.joomla.org/core/nightlies/next_major_list.xml) XML lists
to their details feeds and selects **Full Package** ZIPs for fresh installations.
If a nightly feed is unavailable, discovery tries the corresponding XML from
Joomla's official update-server repository. A failure at both sources is recorded
in the build summary, and the remaining feeds continue independently.
JCB discovery reads only its
[5.x](https://raw.githubusercontent.com/joomengine/Joomla-Component-Builder/refs/heads/5.x/componentbuilder_update_server.xml)
and
[6.x](https://raw.githubusercontent.com/joomengine/Joomla-Component-Builder/refs/heads/6.x/componentbuilder_update_server.xml)
XML manifests. One recent Joomla release request, limited to 100 records, supplies
stable and published preview releases missing from the nightly feeds. Discovery
does not enumerate JCB branches or tags or paginate through old releases.

The build verifies published SHA-256/SHA-512 checksums, fingerprints full packages
without a published checksum, and writes immutable package paths alongside
`dist/assets/version-catalog.json`. Its `generatedAt` field identifies when the
catalog was built. The selectors refresh that published local catalog; they do not
query upstream servers or fetch a newer nightly on their own. Pages rebuilds daily
at 03:15 UTC and on changes to `main`, then publishes only after validation of that
same artifact. Every build requests each moving nightly again. If Joomla's
download server cannot deliver one, the build can recover the same version from
the previous deployment. It verifies the archive's SHA-256 and shows its original
verification date in the selector. After 72 hours, or when a matching archive is
unavailable, that nightly is omitted until Joomla serves it again. The workflow
summary records each affected nightly while healthy packages continue to update.
Checksum, installer and validation failures still preserve the previous deployment.
Use a new site to try a newly published nightly;
retain a complete site export when the exact old build must remain portable.

A separate daily package refresh runs at 00:23 UTC. It resolves released inputs
for the extension recipes, MariaDB bridge and native driver, Adminer, editor
packages, Joomla 5 and 6, and npm tooling. Each resolver starts with the last
successful changes. A failed or timed-out resolver leaves its files untouched.
GitHub Actions reports the affected package in a warning and the run summary.
If there are no verified changes, the job finishes without another build.

Each Joomla major, extension feed and independent npm package can advance
separately. JCB and JCB + MCP share the same JCB archive on Joomla 6. The
editor suite and its notices also move together. If a combined npm lock update
fails, the resolver retries individual changes against the accepted set.
When a Joomla or JCB metadata service is temporarily unavailable, the build
can use the corresponding staged baseline after verifying its archive again.

The accepted changes go to a temporary
branch and through the same native, browser and live JCB checks used for Pages.
A successful candidate fast-forwards `main` and starts publication. If another
commit reaches `main` during testing, the next refresh resolves the new base.
A failed candidate remains available for investigation and the scheduled Pages
build continues using the previously accepted pins. A warning never waives
installation, runtime, browser, integrity or publication checks. The next
scheduled run retries the affected packages. To retry sooner, run **Refresh
Playground packages** on `main` from Actions.

Playground checks for a new published build on startup, when returning to the tab,
and before launching. When a build changes, it refreshes this deployment’s cached
catalogs and offers **Reload Playground**. Stop the running site before reloading;
the live files and database, intentional backups and saved preferences are preserved.

## Build and run locally

Use Node.js 26.12.1 as pinned in [.node-version](.node-version), npm, Git, Docker,
Bash, curl and tar. Native compilation uses the Emscripten image pinned by the
selected int64 release.
This is the tested build runtime; Node.js 24.x has a known
[V8 shared-WASM lifecycle crash](https://github.com/nodejs/node/issues/66366).
JCB uses its original bundled spreadsheet dependencies. No local Composer build
or replacement vendor tree is required.

Clone the playground, resolve the current stable int64 release, and compile the
native adapters with its matching toolchain and configured headers:

```bash
git clone https://github.com/joomengine/playground.git
cd playground
npm ci --ignore-scripts
npm run prepare:php

mkdir -p external
git clone https://github.com/joomengine/mariadb-wasm-bridge.git external/bridge
bridge_ref=$(node --input-type=module -e "import p from './versions.json' with {type:'json'}; console.log(p.nativeDriver.sourceCommit)")
git -C external/bridge checkout --detach "$bridge_ref"

compiler_image=$(node --input-type=module -e "import {loadPhpRuntime} from './scripts/php-runtime.mjs'; console.log((await loadPhpRuntime()).upstream.emscriptenImage)")
docker run --rm -v "$PWD:/work" -w /work -e BRIDGE_SOURCE_DIR=external/bridge \
  "$compiler_image" node scripts/build-native.mjs

MARIADB_DRIVER_DIR=.cache/native npm run build
npm run build:deploys
npm run serve
```

Open <http://127.0.0.1:4173/>. The local server serves static files and supplies
COOP/COEP headers. `PORT` and `HOST` can override its listen address. Build outputs
are written to `dist/`; source downloads and compiled modules are cached under
`.cache/`.

With the matching Emscripten compiler already activated, native compilation can
also run directly with `BRIDGE_SOURCE_DIR=external/bridge node scripts/build-native.mjs`.
Run `npm run prepare:php` at the start of a new build to select the latest stable
release, then rebuild its native adapters. All later build steps use that same
recorded selection. Bridge JavaScript and engine assets come from the verified
MariaDB bridge release.

`prepare:php` always resolves the latest published stable release. The runtime
must advertise mail capture version 1; an incompatible runtime fails validation
rather than silently disabling capture. Release validation is described in the
[mail capture guide](docs/mail-capture.md#runtime-release-policy).

## Build provenance

`package-lock.json` pins the npm packages and their integrity values.
`versions.json` selects the supported PHP minors and stable int64 release policy,
and pins the MariaDB release checksum, native and adapter source hashes, Joomla
distributions and compatible runtime combinations. `.cache/php-int64/resolved.json`
records the published int64 release selected for this build and its archive hashes.
These are build provenance and integrity records, not pins for future builds. Its
verified manifests provide the exact PHP source commits, compiler image and ABI
for the native build.

The build verifies every entry in the selected MariaDB bridge release inventory and
stages its runtime, PHP adapter, engine JavaScript and WebAssembly directly from
that release. Native driver source hashes must match the same release. The
PDO extension’s compiler, PHP version, source hashes, upstream revision, and
binary hash must also match. Native cURL and Sodium modules retain
their matching source inventories, compiler identities and licenses. The CGI
JavaScript adapter records original and adjusted hashes. Each Joomla archive is
verified before staging. A missing driver or mismatched input fails the build.

`dist/assets/manifest.json` records the selected runtimes, extension assets,
preload files, source revisions, and dependency identities. Its `bridge.release`
entry identifies the published release archive. Its complete inventory is retained
under the bridge's versioned asset directory; copied runtime and engine assets retain
their released hashes.
`dist/asset-inventory.json` records the files, sizes, and SHA-256 values in the
assembled site. Updating a dependency means updating its pins, rebuilding its
matching native modules, and running the complete validation suite.

## PHP HTTP requests

PHP’s `curl_*` functions and HTTP stream wrappers perform real HTTP requests
through the Fetch integration. cURL supports request methods, headers,
binary bodies, status codes, redirects, timeouts, and streaming response
callbacks. The native extension is exercised on every supported PHP build,
including the HTTP patterns used by JCB’s file and API helpers.

The shared transport tries GET/HEAD requests directly and uses the configured
Cloudflare Worker once if browser Fetch cannot read the response. Cross-origin
writes use the Worker once when configured; same-origin writes use direct Fetch.
The fallback accepts ordinary HTTP and HTTPS destinations without destination
lists, user verification or session tokens. Set the endpoint in
`config/network.json`; `null` uses direct Fetch only. See the
[network implementation](docs/network.md) and
[Worker deployment](services/network-worker/README.md).

A small native HTTP stream adapter is compiled into the loadable cURL extension.
It preserves `file_get_contents()`, `fopen()`, `get_headers()`, stream contexts,
response-header metadata and caller-local `$http_response_header`, using the same
browser transport. The upstream PHP binary remains unchanged. A version-independent
JCB compatibility guard skips unavailable image-format identifiers instead of
claiming support for decoders absent from the runtime. If JCB cannot cache a public
image, its image helper can display the original HTTPS URL directly. A missing
cache reference can use the existing file verified against its metadata checksum.
These corrections use the installed component’s own metadata; no artwork copies or host lists are
maintained.

Custom extension URLs entered in Rocket are passed to Joomla's normal console
installer: `extension:install --url=URL`. Joomla handles the download, unpacking
and installation. Custom template ZIPs use the same path. Installer errors remain
visible while the site continues opening; required core packages must install
successfully. PHP HTTP requests use the browser's Fetch transport.

Only HTTP and HTTPS are supported. Direct browser requests still follow CORS and
mixed-content rules. The configured fallback carries HTTP destinations
without changing their scheme. The browser controls direct certificate validation, cookies,
forbidden request headers, and connection behavior; options for disabling TLS
verification cannot bypass browser security. Direct browser Fetch hides manual
redirect responses; the configured Worker can expose them. Enable following
explicitly when a PHP cURL client needs redirects.
PHP's cookie-file settings do not create a separate browser cookie store.
PHP-configured HTTP proxies and Unix sockets are unsupported. Requests to PHP in the same
playground instance cannot complete recursively while its worker is already
executing a request; use a separate server or independent instance for HTTP
service calls. See the
[upstream compatibility guide](https://github.com/seanmorris/php-wasm/blob/6e206f8c053f74f209a10d99fab0a7fa74b01ee5/packages/curl/README.md#differences-from-native-curl)
before relying on server-specific networking behavior.

## Using Rocket

On normal entry, Playground connects to an already running live site when its
owner window is available, or resumes the last live site's persisted files and
database. A deliberately stopped site stays stopped until **Start**. With no
existing site, JCB is selected and a ten-second startup countdown begins.
**Stop countdown** cancels it; **Launch** opens the staged target immediately.
Opening configuration or manually selecting a saved site also cancels the
countdown. Manual selections leave the current site running until Launch.
Use `?start=0` to load setup without automatic startup; explicit deployment/share
links keep their own configuration and review requirements.
In Share, **Immediate deployment** adds `immediate=1` to skip that countdown;
leaving it unchecked preserves the normal startup, and `start=0` still prevents automatic launch.
The hint beneath Launch updates with your choices: a prepared fast start, a prepared
base needing additional setup, or a fresh installation that takes longer.

The chevron opens one dashboard containing runtime configuration, site actions
and appearance. **Site** and **Admin**, beside Deployment, navigate the existing
preview without reinstalling Joomla or starting another runtime. Ctrl-click,
Command-click or middle-click either action to open a full Playground view with
its Code, DB and Mail controls, sharing the same runtime, files, database and
inbox. Keep the original owner window open; a raw Joomla link still opens only the site. Admin
uses the normal Joomla authentication flow. The slim header scrolls with the page.
The supplied pearl rocket identifies the favicon,
Deployment, Launch and progress views. Activity remains below the site; About in
the footer lists the technology repositories and distributed notices.

Appearance defaults to **System**, follows operating-system changes live, and
can be overridden with **Light** or **Dark**. The choice is scoped to this tab
session and survives reload; it synchronizes Code, dialogs, the assistant and
detached editor windows. It does not restyle the embedded Joomla template.

The main **JoomEngine Code** action toggles the editor without discarding its
buffers. Its compact header keeps layout/window controls available when action
labels collapse at narrower editor widths. **Accounts** opens AI API settings;
the robot-shaped **AI Assistant** uses the same isolated session connection. See
the [Code guide](docs/joomengine-code-user-guide.md#optional-ai-editing).

The main dashboard selects Joomla, JCB and PHP. Its deployment selector and the
deployment editor show the same built-in and saved custom setups. Selecting one
fills its fields; incompatible runtime choices are disabled. Deployments that
open JCB require a compatible JCB version, while other deployments allow **None**.

The deployment editor configures packages, languages, the site name,
administrator, login behavior, menus and a template. It can install a component from a public
ZIP URL, make one of its frontend views the Home menu item, install a template,
and set its parameters. Installed components, menu layouts and template styles
can be discovered from the running site. See the [deploy guide](deploys/README.md)
for the complete document format and advanced parameters.

Under **Extension packages**, paste a complete HTTP or HTTPS ZIP URL. Use
**Add another URL** for more packages, or remove an unwanted row. The separate
**Advanced options** control exposes the same packages as editable JSON objects
with a `url`. User-supplied checksum fields are ignored; managed core packages
retain their published checksums. Basic fields and advanced JSON stay
synchronized for packages, console commands, menus, content and template
parameters. Invalid JSON remains visible until corrected.

- **Save** in the main action row or deployment editor keeps a named deployment
  recipe in this browser and adds it to both deployment selectors. Editing a
  built-in saves a **Custom** copy; the original remains available.
- **Save as copy** creates another custom recipe. **Delete** removes only a
  custom recipe, leaving existing saved sites intact.
- **Export configuration** downloads the complete version 3 recipe, including
  administrator details. **Import configuration** adds it as a named custom deployment. Configuration JSON does not contain the site's files or database.

- **Use** starts an independent deployment from the editor's configuration and
  prepares a reusable share link.
- **Apply to this site** checkpoints the running site before installing new
  packages or applying configuration. If an operation fails, the recovery action
  restores that checkpoint as a separate site. Removing a package from the editor
  does not uninstall an already installed extension.
- **Restart** confirms before restarting PHP with the current settings and the
  same site files and database. It does not run a fresh deployment.
- **Stop** confirms before stopping the live runtime in all its views and keeps
  its files and database. Restart then becomes **Start**, which resumes that site.
- **Reset**, next to Save, confirms before replacing the current live site with
  the default JCB deployment. The confirmation offers backup or download first.
  Existing backups and custom deployment recipes remain available.
- **Backup** opens and scrolls to the **Backups** panel below the site. The footer
  **Backups** link opens the same panel; opening it does not create an archive.
  Choose **Back up current site** there to make an intentional complete backup.
- **Recover saved site** opens storage without booting Joomla. Download a backup,
  then restore safe error settings if needed; the original configuration is kept
  privately. If MariaDB cannot start, recovery opens the saved PHP files read-only
  so they can be downloaded without changing either saved store. That recovery
  ZIP contains files and private settings, but no SQL database; it does not repair
  a failed database. **Reset and launch** provides an explicit fresh start from the failure screen.
- **Configure deployment → Use this deployment** creates an independent site from
  the editor configuration. **Save** keeps the recipe for reuse; dashboard **Launch**
  opens the selected saved site. The current runtime stays open until the new
  launch completes its dirty-work checks.
- Legacy saved-site controls are inside Backups. **Rename** changes a selected
  entry's display label. **Delete saved site** removes its files, database and
  editor drafts after confirmation, without launching it. The live site is
  protected; locked or failed deletion retains the entry so it can be retried.
- **Download** keeps its existing complete-site, files-only and SQL choices.
  Download filenames include the UTC date and time to the second.
- **Upload** restores a complete site ZIP into the live workspace. It persists
  automatically, but creates no backup unless you explicitly request one.
- **Hide controls** in either the header or footer hides both bars, settings and
  activity together. Joomla keeps the same running iframe, current page and
  unsaved work. Small restore tabs occupy the top-left and bottom-left document
  boundaries and scroll away in the middle of a long page. Each reveals the
  controls and scrolls to its corresponding header or footer without restarting
  or transferring the site.

The live site persists automatically in browser-managed storage; there is no
Keep switch or manual site-save step. This persistence is separate from named
deployment recipes and intentional backup archives. Returning to a persisted
site restores its last safe in-site route. Route metadata excludes action/security
parameters and credentials; a missing page falls back to the initial route.
Explicit URL or edited initial-page choices remain authoritative.

One window owns the runtime and its storage lock. Additional full Playground
views share that owner instead of starting PHP or MariaDB again. If the owner
closes, a companion can explicitly start the last persisted site in its own
window. This resumes saved data; it cannot recover unfinished work from a closed
runtime. A missing saved site is reported instead of silently redeploying it.

Completed runtime changes trigger background persistence. File and database
flushes are serialized together, and failures remain visible instead of advancing
the saved-state indicator. Stop waits for this work before releasing the runtime.
A whole-page reload can resume persisted data without a manual Save. Unsaved
Joomla forms and editor buffers still need their own save or submit action.
**Reload** in the editor flow remains a preview refresh: it waits for in-flight
editor saves, does not write dirty buffers, and does not restart PHP.

Backups contain the complete exported site files and database, plus deployment
and runtime settings such as the PHP version. They do not depend on an older
published base remaining available. Creating one leaves the running site open.
The panel lists each backup with its size, timestamp and versions, and offers
restore, download and delete. Restoring a backup copies it into the live workspace
and leaves the stored backup intact. The next backup offers **Update this backup**,
**Create a new backup**, or Cancel. Updates replace the selected archive atomically;
backups never accumulate automatically.

The archive is prepared first, then its actual size plus a 10 MiB margin is
compared with the browser's estimated available storage. Existing live data and
backups already count toward used space. A quota or write failure states that no
new backup was saved and offers the prepared archive for download; an existing
backup being updated remains unchanged. Download it to keep that version.
Browser storage estimates are approximate, and the panel also handles a rejected
write after a successful estimate.

The Backups panel shows the browser storage estimate and other removable
Playground data, including previous live sites, legacy stored deployment images,
custom deployment recipes and saved interface preferences. Its clear action
preserves the current live site. Unassigned Playground stores require individual
confirmation and are excluded from bulk clearing. Active or locked stores cannot
be removed; unrelated origin data is not cleared. Fresh deployments continue to
use published prepared builds or the selected installation recipe, independently
of these full backup archives.

The credentials dialog shows the generated administrator login details, including
when automatic login is disabled. Each fresh site receives new credentials;
saved sites retain theirs. Credentials stay in private runtime metadata outside
the webroot and share links. Saved custom recipes, full configuration JSON exports
and complete site downloads retain the known sandbox administrator. Browser
storage, including browser-held backups, can be evicted or cleared; download a
complete archive for a copy outside the browser. Persistence reports completion
only after both stores flush; closing a tab cannot guarantee unfinished work
completes.

Extension and template URLs are passed to Joomla's installer. Downloads use the
shared HTTP transport, including its fallback for browser CORS and mixed-content
failures. Joomla decides whether the retrieved archive is an installable package.
The Playground does not add a runtime package checksum or download-size gate.
Maintained build recipes keep pinned digests for reproducible static builds.

Each extension, template or language ZIP installed by the deployment helper gets
300 seconds of PHP execution time and a 330-second host deadline. The allowance
applies to that installer request. Ordinary page requests and Joomla administrator
uploads use the selected PHP settings (300 seconds each for input and execution
by default). Preset and manually supplied packages use the same installation policy.
A timeout stops setup without replaying the installer or marking the site ready;
the partially installed site requires recovery or a fresh deployment.

JavaScript callers of `installExtension(runtime, bytes, options)` can set
`executionTimeSeconds` to an integer from 5 to 300. Its default is independent of
`phpSettings.max_execution_time`, so an explicit smaller installation allowance
is respected. Optional `timeoutMs` must allow at least 30 seconds beyond that PHP
allowance and cannot exceed 600,000 milliseconds. Invalid or contradictory
budgets are rejected before the package is written. Host deadlines start when
the operation leaves the runtime queue, and a host timeout terminates the PHP
worker in both browser and Node build runtimes. Raising only `timeoutMs` does not
raise PHP's execution allowance.

Shared configurations with custom packages, commands or site content pause for
review before launching. Installed code shares the playground origin and can access
other sites saved on that origin; separate site keys are an organizational feature.

Startup commands are arrays of Joomla console arguments, executed in order after
package installation and without a shell. For example:

```json
[["cache:clean"]]
```

Use command names and arguments directly, without `php`, a script path or shell
operators. A failed installation or command stops setup and reports its details.
An interrupted initial installation must be reset before retrying. Reopening a
completed site does not replay its original deployment commands.

A complete export contains `site/`, `database.sql`, `database.ndjson` for
prepared-site import, `export.json`, and `DEPLOYMENT.md`. Its Joomla configuration
uses portable paths and placeholder hosting database settings. Follow the
included instructions to upload files, import SQL, and configure the destination
database. Private runtime files, browser sessions, and generated caches are
excluded. Complete site downloads include the runtime settings, opening page,
and known sandbox administrator credentials in `export.json`. **Upload** restores
the installed files and database, including subsequent edits, with those same
credentials and opening page under a new live-site identity. It does not rerun
extension installation or deployment commands. Ordinary extension ZIPs and
incomplete exports are rejected.

One SHA-256 content hash covers the exported site files and database, excluding
`export.json` and export instructions. Upload reports **Package validated.** when
the payload matches and rejects a mismatch before restoring the site. Older
complete exports without a content hash remain importable and show a brief notice
that validation is unavailable. Files-only ZIP and SQL-only downloads are also available. Tables,
views, and simple triggers are supported. Stored routines, events, compound
trigger bodies, system-versioned tables, cross-database references, and aliases
or common table expressions matching the source database name stop export with
an explicit error.

## Interface and Joomla languages

Rocket starts in English. Its independent language selector offers English,
Afrikaans, German, French, Italian, Spanish, Simplified Chinese, Dutch, Hebrew,
Greek, Arabic, Portuguese, Russian, Japanese, Korean, Hindi, Bengali, Turkish,
Indonesian and Ukrainian. Hebrew and Arabic use a right-to-left interface.
Translated interface catalogs load on selection. The preference is saved locally;
`?uiLanguage=af` selects Afrikaans explicitly. This changes Rocket's controls,
dialogs and footer, without changing Joomla or downloading a Joomla language pack.
Technical details from PHP, Joomla and installed extensions retain their original
messages in the activity log.

The dashboard's Joomla Language and the Deployment dialog's Site Languages use
the same selected-version catalog. Focus or open either selector to browse tags
and language names, or type to filter and enter a custom tag. Site Languages
supports multiple removable selections. Script subtags such as `sr-Latn-RS` are
accepted; a custom tag still needs a usable pinned or explicitly configured
language package before launch. Entering a tag alone does not install an
unavailable package.

Ordinary Joomla deployments use Joomla's English default. The multilingual
heritage deploy installs **Afrikaans, German, French, Italian, Spanish, Simplified
Chinese, Dutch and English**, with **Afrikaans first and default**. Selecting a
multilingual deployment enables the corresponding content languages, language
filtering, switcher and language-specific home pages.

Language packs are separate installable ZIPs fetched only for the selected Joomla
languages; an English-only site downloads none. The build assembles deterministic
packages from pinned official Joomla translation sources and serves verified ZIPs
on the playground origin when direct package-host CORS would block browser
installation. Translations are not embedded in PHP or eagerly preloaded. Exact
source revisions, file hashes and license details are documented in
[the language package notes](dependencies/joomla-languages/README.md).

## PHP configuration and capabilities

The **PHP settings** dialog changes the running PHP configuration and restarts its
worker while preserving files and database. It verifies the effective values
reported by PHP and attempts to restore the previous configuration if startup
fails. The same `phpSettings` object works in deployment documents and repository
deploys:

```json
{
  "upload_max_filesize": "128M",
  "post_max_size": "160M",
  "max_execution_time": 300,
  "max_input_time": 300,
  "max_input_vars": 10000,
  "memory_limit": "512M"
}
```

These defaults cover JCB's published guidelines with extra POST, form-variable
and memory headroom. POST size must exceed the upload limit, and PHP memory must
leave at least 64 MiB above POST size. The editor validates bounded values rather
than accepting arbitrary ini directives. Service Directory inherits these defaults.
Deployments and saved sites can specify their own PHP settings. For ordinary HTTP
requests, the host allows input time plus execution time plus 30 seconds for cleanup,
with a minimum of 180 seconds and a maximum of 600 seconds. Browser and Node
SDK calls to `runPhp()` use the same deadline unless the caller sets `timeoutMs`.
A PHP memory limit is not a guarantee that a particular browser or device can
allocate that much memory.

MariaDB uses a 128 MiB server packet limit and a 64 MiB initial InnoDB buffer pool.
Transport bounds are 32 MiB per JSON request, 64 MiB per JSON response and 128 MiB
of queued requests. These are operation limits, not a small total-database quota:
base64 encoding, PHP memory and the database heap still constrain individual results.
Exports transfer large values in bounded chunks and report destination packet limits.
Database-limit controls in Rocket are deferred; the bridge already exposes bounded
startup options and MariaDB's supported settings for future integration.

The PHP runtime includes the real PDO MySQL bridge, cURL, fileinfo, Sodium,
GD, Intl, mbstring, OpenSSL, DOM, SimpleXML, XML/reader/writer, JSON, ZIP and zlib
extensions. CI integration tests exercise image decoding, Unicode/XML, archives,
cryptography, database access and uploads. Those tests live in
`test/runtime-profile.integration.mjs`, `test/native-pdo.runtime.mjs` and the
native extension integration suites; startup does not run them. GD supports JPEG, PNG and WebP; AVIF
and XPM are not built into this runtime. The [official Joomla Docker image](https://github.com/joomla/docker-joomla)
is a setup reference, while browser limitations remain explicit below.

The Joomla 6 **JCB + MCP** deploy installs the unchanged MCP package and configures
its native Joomla token-authenticated HTTP endpoint for clients in the same browser.
Browser tests exercise HTTP initialization, tool discovery, an action
description and a category read through Joomla's API. The read uses a nested
same-site HTTP request and verifies the returned category data, followed by MCP
and frontend health checks. Native processes and stdio are outside this
integration. See [the MCP integration notes](dependencies/mcp/README.md).

## Embedding and URL configuration

Repository deploys define packages, language packs, content, and console
commands. See the [contributor guide and schemas](deploys/README.md) to add
another recipe. The default is `jcb` on both Joomla 5 and Joomla 6;
`blank` installs Joomla alone. Deployment documents can also be composed entirely
in the interface without changing this repository.

- [JCB — default on Joomla 5 or 6](https://playground.joomengine.org/?deploy=jcb)
- [JCB + MCP — optional on Joomla 6](https://playground.joomengine.org/?deploy=jcb-mcp)
- [Service Directory — Joomla 5 or 6](https://playground.joomengine.org/?deploy=servicedirectory)
- [Joomla only](https://playground.joomengine.org/?deploy=blank)
- [Multilingual heritage site](https://playground.joomengine.org/?deploy=heritage-demo)
- [Heritage built from its recipe](https://playground.joomengine.org/?deploy=heritage-demo&fresh=1)
- [Patch Tester](https://playground.joomengine.org/?deploy=patchtester)
- [Weblinks](https://playground.joomengine.org/?deploy=weblinks)
- [Joomla 5.4](https://playground.joomengine.org/?joomla=5.4)
- [PHP 8.5](https://playground.joomengine.org/?php=8.5)
- [Start logged out](https://playground.joomengine.org/?login=no)

`fresh=1` creates a new live-site key and bypasses prepared snapshots. Replacing
the current live site offers backup or download first. The flag is consumed after
launch and the new key stays in the address for subsequent reloads. Use Reset to
replace the current site with the default JCB deployment after confirmation.

The build stages verified packages on the same origin. For `prebuild: true`
recipes, `npm run build:deploys` installs real Joomla, exports it, and imports
the archive into a second runtime with new credentials before publishing it.
Prepared copies match an exact Joomla release. JCB and the heritage demonstration
are prepared for both catalog releases. Opening JCB restores the installed files
and database instead of repeating its installer. New sites created from prepared
images receive their own configured administrator; PHP settings and explicit extension, language, menu
and template choices still apply. `fresh=1` builds the original recipe instead.

The scheduled update checks the official extension feeds for the latest stable
JCB package on each supported major, Service Directory and JoomEngine MCP. It
also checks the official Patch Tester and Weblinks GitHub release assets. The
update records the exact package URL and digest in the affected recipes. JCB
and JCB + MCP use the same verified archive on their shared Joomla major.
CI installs and independently restores prepared JCB copies before publication.
Existing saved sites are preserved. A new deployment uses a prepared copy only
when its exact Joomla/JCB selection matches that copy; other listed versions
install automatically from their verified staged packages.

The interface recognizes these query parameters:

| Parameter | Meaning |
| --- | --- |
| `deploy=jcb` | Choose a repository deploy; `blank` installs Joomla alone |
| `joomla=5.4` | Resolve a minor or exact version to a tested catalog release |
| `php=8.5` | Select the PHP minor whose patch version is pinned in the catalog |
| `path=/administrator/` | Initial page inside Joomla |
| `toolbar=0` | Hide the header and footer together, with edge tabs to restore them |
| `persist=0` | Ignored by the Rocket interface; its live site always persists |
| `language=en-GB` | Select the Joomla language; another supported tag installs its pack |
| `uiLanguage=af` | Select Rocket's interface language independently |
| `name=Client%20demo` | Set the Joomla site name |
| `login=no` | Start or reopen with the administrator logged out |
| `fresh=1` | Create an independent site from the recipe |
| `key=example` | Reopen a saved site in this browser |
| `extensions=[...]` | Additional objects containing `url`; custom checksum fields are ignored |
| `commands=[["cache:clean"]]` | Additional Joomla console argument arrays |
| `start=0` | Show setup first; the default page offers a ten-second countdown |
| `immediate=1` | Skip the countdown for automatic deployment; `start=0` still takes precedence |
| `config=https://example.org/deploy.json` | Load a public deployment document through the shared HTTP transport |

For a deployment hosted at `/playground/`, this same-origin iframe opens an
administrator playground with the header and footer hidden:

```html
<iframe
  src="/playground/?joomla=6.2.0&php=8.4&path=%2Fadministrator%2F&toolbar=0&start=1"
  title="Joomla Playground"
  allow="cross-origin-isolated"
  style="width:100%;height:800px;border:0"
></iframe>
```

The embedding page must also provide the isolation policy required by the
browser. The iframe permission alone cannot make an unisolated parent page
cross-origin isolated. Start with same-origin embedding and matching COOP/COEP
headers. `toolbar=0` starts with both bars hidden and the same restore tabs
available. A raw site-preview URL still requires its owning playground tab.
**[Present live](docs/live-presentations.md)** lets invited viewers watch the current
Playground tab with optional microphone audio and a camera inset. Presenting requires a browser
that can verify the selected tab. Other browsers can still watch. The site stays in the
presenter’s browser. Live is [off by default on forks](docs/fork-playground.md#configure-live-presentations).

**Share** launches an independent installation from the same public deployment
configuration; hiding controls keeps the current site running in its original tab.

Share includes the complete public deployment: Joomla/PHP versions, PHP settings,
site name, packages, language selections, menus, template parameters, login choice
and setup commands. Advanced configurations use an encoded `#deploy=` fragment.
The Share dialog always exposes the link for manual copying if clipboard access
is unavailable. Links are limited to 16 KiB; JSON documents to 1 MiB.

Share URLs use public version 1 documents and exclude administrator credentials
and local site keys. Custom shares include their complete recipe, so the recipient
does not need the sender's browser registry. **Export configuration** downloads a
version 2 document with the deployment name, compatibility requirements, all setup
fields and administrator details; **Import configuration** adds it to the custom deployment list.
Public hosted configuration URLs use the same password-free format as shares.
Neither format transfers saved files or database content; use a complete site
download for that. The [document schema](deploys/document.schema.json) and
[deploy guide](deploys/README.md#compose-a-deployment-without-a-repository-change)
describe the JSON format, menu/template fields and hosted configuration URLs.

## JavaScript API

Import `src/playground.mjs` from the built deployment. Call
`prepareEnvironment()` before collecting settings: on a host without isolation
headers, its first invocation can require one page reload after the service
worker takes control. The supplied interface performs that reload automatically.

The following complete module can be placed in a module script on a page at the
root of the built deployment. It starts a temporary Joomla site, displays the
administrator password, executes a PHP database query, and provides a close
button:

```js
import { createPlayground, prepareEnvironment } from './src/playground.mjs';

const output = document.createElement('pre');
const frame = document.createElement('iframe');
const closeButton = document.createElement('button');
closeButton.textContent = 'Close playground';
closeButton.disabled = true;
frame.title = 'Joomla';
frame.style.cssText = 'width:100%;height:700px;border:0';
document.body.append(output, closeButton, frame);

try {
  const environment = await prepareEnvironment();
  if (environment.reloadRequired) {
    location.reload();
  } else {
    const password = `Jp!${crypto.randomUUID()}`;
    const site = await createPlayground({
      phpVersion: '8.5',
      joomlaVersion: '6.2.0',
      siteName: 'API demonstration',
      initialPath: '/administrator/',
      persistence: false,
      storageKey: 'api-demo',
      autoLogin: true,
      admin: {
        name: 'Playground Administrator',
        username: 'admin',
        email: 'admin@example.test',
        password,
      },
      extensions: [],
      startupCommands: [],
    }, {
      onProgress: ({ message }) => { output.textContent = message; },
    });
    frame.src = site.url;
    const result = await site.runPhp(`<?php
      $db = new PDO('mysql:dbname=joomla;charset=utf8mb4', 'root', '');
      echo $db->query('SELECT VERSION()')->fetchColumn();
    `);
    output.textContent = `Administrator: admin\nPassword: ${password}\nMariaDB: ${result.text}`;
    closeButton.disabled = false;
    closeButton.addEventListener('click', async () => {
      closeButton.disabled = true;
      try {
        await site.close();
        frame.remove();
        output.textContent = 'Playground closed.';
      } catch (error) { output.textContent = error.message; }
    }, { once: true });
  }
} catch (error) {
  output.textContent = error.message;
}
```

`createPlayground(config, { onProgress })` returns a handle only after Joomla
provisioning completes:

| Handle member | Result |
| --- | --- |
| `url`, `baseUrl` | Initial page and site root URLs |
| `runtimeInfo` | Actual PHP version, loaded extensions, PDO drivers and effective ini settings |
| `configuration` | A copy of the resolved current configuration |
| `installation` | Joomla version, site name, and whether saved data was reopened |
| `request(path, init)` | A standard `Response` for an internal site request |
| `runPhp(source, { timeoutMs })` | CGI result with `status`, `headers`, binary `body`, and decoded `text` |
| `mail.state` | Current `{ count, closed, error, version }` inbox metadata |
| `mail.list()`, `mail.get(id)` | Newest-first summaries, or one message with copied raw bytes and parsed preview |
| `mail.clear()`, `mail.subscribe(listener)` | Clear the inbox, or observe metadata changes; subscribe returns an unsubscribe function |
| `fs.mkdir(path)` | Create directories in the virtual filesystem |
| `fs.writeFile(path, textOrBytes)` | Write a virtual file |
| `fs.readFile(path)` | Read bytes; pass `{ encoding: 'utf8' }` as the second argument for text |
| `fs.readdir(path)`, `fs.stat(path)`, `fs.unlink(path)` | Inspect or remove virtual files |
| `flush()` | Flush both stores |
| `keep()` | Persist a temporary site's current state; returns its replacement handle |
| `checkpoint()` | Create a private recovery snapshot, including administrator state |
| `updatePhpSettings(settings, phpMinor?)` | Restart PHP, validate effective values and preserve site data |
| `switchPhpVersion(phpMinor)` | Restart on another compatible pinned PHP build |
| `discoverConfiguration()` | Discover installed components, frontend layouts, menus and templates |
| `applyConfiguration(configuration)` | Apply additions and site settings with a recovery checkpoint |
| `exportSite({ format })` | Return `{ bytes, filename, mimeType, metadata }`; format is `bundle`, `files`, or `database` |
| `recovery` | Recovery metadata when opened with `createPlayground(config, { recovery: true })` |
| `repairConfiguration()` | Back up configuration and restore safe Joomla debugging/error settings |
| `exportRecoveryFiles()` | Download raw saved files, including private credentials and sessions; does not include SQL |
| `close()` | Close the instance while keeping saved data |
| `reset()` | Close the instance and delete its saved data |

The dashboard's complete-site download calls
`exportSite({ format: 'bundle', includePlaygroundConfiguration: true })` to include
the runtime configuration, opening page and known administrator in `export.json`.
Internal prepared-image builds omit that option. Files-only and SQL-only exports
do not include this restore metadata.

`resetPlayground({ storageKey })`, exported from the same module, erases a closed
or partially installed saved site. Call it only after the user confirms deletion.
Private checkpoints include authentication state: keep them local and do not
use them as public deployment documents. The filesystem document root is
`/persist/www`. `runPhp` executes through CGI; it is not a shell or an unrestricted
host command interface.

Mail reads and notifications remain available while PHP is busy or paused in the
debugger. Routine companion notifications contain inbox metadata only; message
bodies are returned by an explicit `mail.get(id)`. The [mail API guide](docs/mail-capture.md#javascript-api)
defines parsing, failure and lifecycle behavior.

## Hosting and GitHub Pages

Serve the entire `dist/` directory over HTTPS, or use localhost for development.
Do not open `index.html` through `file://`. WebAssembly modules and other assets
must remain at their generated relative paths. Serve `.mjs` as JavaScript and
`.wasm`/`.so` as `application/wasm`.

A static host that supports response headers should supply:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

MariaDB requires `SharedArrayBuffer`, a secure context, and cross-origin
isolation. The playground also requires service workers, IndexedDB, and Web
Locks. GitHub Pages cannot configure these response headers directly, so the
included service worker adds them to controlled responses and the interface
reloads once to activate isolation. That worker also handles the PHP site routes;
do not replace it with an unrelated isolation worker.

The credentialless policy allows ordinary public images, classic scripts, and
stylesheets to load directly from their original hosts without requiring CORS or
CORP response headers. These cross-origin `no-cors` requests omit cookies and
other credentials. Fonts, JavaScript modules, and requests that read remote data
still follow normal CORS rules; an explicit remote CORP restriction is respected.
No extension-specific image URLs or artwork snapshots are maintained.

When `credentialless` does not expose browser isolation and the required APIs,
startup automatically tries `require-corp`. CI exercises automatic fallback and
real PHP/MariaDB/Joomla startup in Chromium and WebKit; device names and screen size
do not select a policy. See [browser compatibility](docs/browser-compatibility.md) for the tested
engines and remaining physical-device checks.

In the JoomEngine repository, the **Publish playground to Pages** workflow runs on every push or merge to
`main`, daily at 03:15 UTC to refresh the current and nightly packages, and can
also be started manually on `main`. It validates first, then deploys that exact
tested artifact through the `github-pages` environment. Scheduled runs use the
same checks and installation gates as other releases. Upstream download failures
or failed validation prevent deployment and leave the last published site intact.
Every build resolves the latest published stable PHP runtime and validates the
resulting distribution. Publication requires a verified release and deploys the
exact artifact that passed those checks.

For the official site, configure Pages with source **GitHub Actions** and custom domain
**playground.joomengine.org**. The committed `CNAME` is copied into the build.
Point the domain's DNS CNAME record to `joomengine.github.io`, then enable HTTPS
in Pages once GitHub has provisioned its certificate. Repository environment
approvals still apply.

## Validation

Run source checks and helper tests after installing dependencies:

```bash
npm run check
npm test
```

After compiling the drivers, validate native PDO against the real upstream PHP
and MariaDB packages:

```bash
(cd external/bridge && npm ci --ignore-scripts && npm run prepare:engine)
PHP_WASM_MODULE_ROOT="$PWD/node_modules" \
PHP_WASM_EXTENSION_DIR="$PWD/.cache/native" \
node --test external/bridge/native/tests/upstream.test.mjs
node --test test/fileinfo.integration.mjs test/curl.integration.mjs test/sodium.integration.mjs
```

Build the static site, install the browser engines, and run browser integration:

```bash
MARIADB_DRIVER_DIR=.cache/native npm run build
npx playwright install --with-deps chromium firefox
npm run test:provisioning
npm run build:deploys
npm run test:browser
node --test test/version-catalog.browser.mjs
```

The browser suite uses real PHP, native PDO, MariaDB, and Joomla. It exercises
catalog combinations, administrator access, extension installation, configuration,
automatic live persistence, restart, PHP settings, exports, sharing,
live header/footer hide-and-restore controls, responsive layout and timeout recovery.
The prepared JCB regression creates a Joomla record and changes its configuration
file, then checks both and administrator access across whole-page reloads.
Recovery checks verify that exporting files after a database startup failure
leaves the saved file and database stores unchanged.
Mail coverage exercises real PHP/Joomla/JCB sends, nested requests, console and
debugger paths, inbox lifetime and export exclusion. Focused checks also cover
capture rejection and missing acknowledgements, byte-preserving MIME downloads,
parser failure, shared companion state and isolated HTML previews; see the
[mail validation commands](docs/mail-capture.md#validation).
`PLAYGROUND_BROWSERS`, `PLAYGROUND_PHP_VERSIONS`, `PLAYGROUND_JOOMLA_VERSIONS` and
`PLAYGROUND_SCENARIOS` narrow local investigations.

CI runs source checks and unit tests first. Documentation-only pull requests skip
native/browser jobs. Presentation-only changes run the default Joomla / PHP
combination recorded in the runtime manifest with deployment, lifecycle and Rocket checks. Runtime, deployment,
configuration and unclassified changes run the full supported matrix, as do
`main` and manual builds. Chromium and Firefox validate in parallel jobs against
the same built artifact. Native/compiler caches require exact source and toolchain
identities; build-time source downloads retain checksum validation. Provisioning uses bounded
concurrency and browser scenarios fail promptly. Pages publishes only the exact
artifact whose selected checks passed, and CI retains diagnostic output.
A separate Chromium/Firefox version-catalog job installs the actual staged
selection packages from that same candidate artifact and retains receipts in
`test-results/`. Its success is required whenever a build is selected; it does not
replace the existing runtime or interaction checks.
Warm-cache presentation changes reuse already validated native extensions and skip
the duplicate complete provisioning suite; runtime changes and native cache misses
still execute those contracts.

An installed fixture extension must render its own nested image, stylesheet and
script; a separate fixture verifies external resources alongside native database
queries. Missing images, scripts, styles and fonts fail validation, with their
URLs and browser diagnostics retained. A controlled cross-origin PHP read also
verifies that a transport failure reports its error promptly and leaves PHP and the
database usable. The playground does not replace artwork or hide production errors.

Firefox 157 emits an empty-URL service-worker diagnostic for some successful native
redirects, including a minimal `Response.redirect()` with no playground runtime.
The browser suite reproduces that behavior independently, then records it separately
only for verified Joomla form and language redirects with the same exact diagnostic.
Receipts retain the complete messages and HTTP proof. Other console errors still
fail validation, and production console output is not suppressed. The isolated
reproduction is in [test/firefox-redirect-probe.mjs](test/firefox-redirect-probe.mjs).

## Scope and limitations

This is a browser-local environment for trusted development and demonstrations.
Installed extensions and PHP code run with access to that playground’s files and
database. Keep independent applications in separate site keys; this is not a
multi-tenant hosting boundary.

The bridge supports up to 32 independent PDO connections per MariaDB instance,
uses PDO emulated prepares, and does not implement `mysqli` or remote database connections. Integer
values within PHP’s integer range are returned as integers; larger integers and
DECIMAL values remain exact strings. `PDO::ATTR_STRINGIFY_FETCHES` requests
numeric strings explicitly. Files and database state are separate stores; they
are not committed together as one transaction.

The verified JavaScript CGI adapter supports binary POST, PUT, PATCH and
DELETE bodies, including large multipart uploads. It awaits preload completion
before restoring a restarted runtime’s files. Request queues, source size,
body size and execution time remain bounded. A recoverable PHP application error
preserves its HTTP error response and files, resets abandoned database sessions,
and prepares PHP for the next request without replaying uncertain writes. On a
worker timeout, use the recovery controls or restart the instance.

Host processes, system executables, arbitrary socket services, and a production
mail server are not supplied by this static playground. Extensions that require
those facilities need a different environment. The runtime's virtual Sendmail
path captures supported local mail without starting a host process or delivering
it. Explicit SMTP and HTTP mail providers bypass that capture path; imported
Joomla mail settings are preserved. Installing an extension and passing
the integration checks does not prove every workflow of every Joomla extension is
browser-compatible; exercise the particular component operations you plan to
demonstrate. Browser storage, WebAssembly memory and CORS still apply.
