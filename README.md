[![Latest Release][latest-release-shield]][latest-release-url]
[![Contributors][contributors-shield]][contributors-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![AGPL License][license-shield]][license-url]
[![Docker Pulls][docker-pull]][docker-url]
[![GHCR Pulls][ghcr-pulls]][ghcr-url]

<!-- PROJECT LOGO -->
<br />
<p align="center">
  <a href="https://github.com/mealie-recipes/mealie">
<svg style="width:100px;height:100px" viewBox="0 0 24 24">
    <path fill="currentColor" d="M8.1,13.34L3.91,9.16C2.35,7.59 2.35,5.06 3.91,3.5L10.93,10.5L8.1,13.34M13.41,13L20.29,19.88L18.88,21.29L12,14.41L5.12,21.29L3.71,19.88L13.36,10.22L13.16,10C12.38,9.23 12.38,7.97 13.16,7.19L17.5,2.82L18.43,3.74L15.19,7L16.15,7.94L19.39,4.69L20.31,5.61L17.06,8.85L18,9.81L21.26,6.56L22.18,7.5L17.81,11.84C17.03,12.62 15.77,12.62 15,11.84L14.78,11.64L13.41,13Z" />
</svg>
  </a>

  <h3 align="center">Mealie</h3>

  <p align="center">
    A Place For All Your Recipes
    <br />
    <a href="https://docs.mealie.io/"><strong>Explore the docs »</strong></a>
  <a href="https://github.com/mealie-recipes/mealie">
  </a>
    <br />
    <a href="https://demo.mealie.io/">View Demo</a>
    ·
    <a href="https://github.com/mealie-recipes/mealie/issues">Report Bug</a>
    ·
    <a href="https://github.com/mealie-recipes/mealie/pkgs/container/mealie">GitHub Container Registry</a>
</p>




[![Product Name Screen Shot][product-screenshot]](https://docs.mealie.io)

# About The Project

Mealie is a self hosted recipe manager, meal planner and shopping list with a RestAPI backend and a reactive frontend built in Vue for a pleasant user experience for the whole family. Easily add recipes into your database by providing the URL and Mealie will automatically import the relevant data, or add a family recipe with the UI editor. Mealie also provides an API for interactions from 3rd party applications.

- [Remember to join the Discord](https://discord.gg/QuStdQGSGK)!
- [Documentation](https://docs.mealie.io/)


## Nimi fork

This fork starts from [mealie-recipes/mealie](https://github.com/mealie-recipes/mealie/tree/ae477a554e164ed13bed78dedc1c497d28283d09) at `ae477a554e164ed13bed78dedc1c497d28283d09` (3.31.0). The native target is the existing Nuxt kitchen with its FastAPI/SQLAlchemy backend, not a replacement recipe demo. Mealie still owns its household permissions, ingredient parsing, imports, meal plans, shopping and backups. Nimi owns model selection and protected execution. The static Web companion requires the PC kitchen; it must not use an operator account or an inference endpoint of its own. User guides: [English](NIMI_APP.en.md) · [中文](NIMI_APP.zh.md). This fork is not a published Nimi Catalog release.

### Develop and package the fork

Use Node 24.22.3+, pnpm 10.34.7 and Corepack. The Nuxt app keeps its own frozen pnpm 12.23.0 lock. The native build needs Python 3 on the build machine: `scripts/kitchen-uv.mjs` uses the uv version in `mise.toml` and bootstraps a project-local copy if needed. uv installs the locked Python 3.14 kitchen; end users do not install Python, Node or FFmpeg. The build downloads a digest-checked ingredient tagger and includes it with the database migrations and media tools. Directory authentication requires a separately provisioned OpenLDAP deployment; the Desktop worker does not read host LDAP settings or bypass a restored account’s authentication method.

1. For this pre-release checkout, obtain the exact App Tools tarball named in `pnpm-workspace.yaml` from its package owner. Place it in `.nimi/local/packages/` before `pnpm install --frozen-lockfile`. The other Nimi packages resolve from the registry. Do not substitute a different archive under the same name or commit a machine-local archive. Once matching packages are published, switch to registry resolutions and regenerate the lock before publishing.
2. Run `pnpm exec nimi-app check`. Open Nimi Home, enable Developer Mode and run `pnpm dev`; it prepares the kitchen and serves the existing frontend. To resume a kitchen, use `pnpm dev -- --list-registrations`, then `pnpm dev -- --resume <current-selector>`. Do not create a new registration to recover existing data.
3. For the Web companion, provide `NIMI_WEB_TLS_KEY` and `NIMI_WEB_TLS_CERT` for a **browser-trusted** `mealie.localhost` certificate, then run `pnpm dev:web` and open `https://mealie.localhost:4506/`. Official Realm must recognize the exact development client, origin and callback declared in `nimi.app.yaml`. If the account page stops at “Connect an application” with `RUNTIME_CLIENT_NOT_ADMITTED` on the source lookup, the developer needs [Registry source admission](https://github.com/nimiplatform/nimi-app-registry#remote-application-sources). Once admitted, connect to a PC on the same Realm, confirm the source and kitchen operations in Home, and approve the browser link from the signed-in Mealie kitchen.
4. Run `pnpm exec nimi-app test`. On the matching native host, run `pnpm exec nimi-app build --target macos-aarch64` or `--target windows-x86_64`, then `pnpm exec nimi-app pack --target <same-target> --production` for local import. An archive packed without `--production` is not installable. The local archive is not a registry release or a Catalog install.
5. For Web packaging set `NIMI_WEB_VERSION=3.31.0` and `NIMI_WEB_ARCHIVE=nimi-web-3.31.0.zip`, then run `pnpm run build:web:release`. For the separate Storefront candidate use `pnpm exec nimi-app check --storefront` and `pnpm exec nimi-app pack --storefront --rev 1`. The three managed GitHub workflows build different artifacts. Before any tag, all dependencies must resolve on a clean runner, the native targets must be tested, and GitHub release immutability and tag protections must be in place. No local packaging command admits an App or publishes it.

### Pre-release verification

- **Supervised macOS kitchen:** The working fork uses SDK `0.24.0-rc.14`, Kit `0.24.0-rc.23` and the local App Tools `0.16.0-rc.25` archive. Mealie imported pasted text and a Markdown recipe with a real model. The kitchen retained the recipe, a scheduled dinner and the grocery items after restart. Review model output: one import repeated step text as a heading.
- **Supervised macOS, December 2:** Resuming the existing registration initially stopped before Nuxt started. A nested script picked up global pnpm 12.21.0. After routing nested commands through Corepack, the same registration opened the kitchen and displayed Mint Cucumber Toast and Lemon White Bean Bowl. With the current model selection, the AI importer accepts recipe documents and requests a different selection for photos or video transcription. Image and audio imports remain unverified.
- **Home local import, macOS arm64:** The `3.31.0` candidate has SHA-256 `bd964b061aa0ed7650284a5af2e54756a18e17824546fdad953557d16287fe3f` and is `production-unsigned` (no Developer ID or notarization). On December 2, the installed copy's `app-info.json` hash began `2e94a1f357af`; the same file inside the candidate began `6900e248f350`. After selecting the candidate under Apps → Add App → Import local package, Home displayed “Select a package with a newer version number.” The earlier install was preserved. Recipe import, dinner, groceries and readback after restart remain unverified for this candidate. Later worker-entry and FFmpeg notice fixes are in the source tree.
- **Local Web companion, December 2:** After the user signed in through the original Firefox tab, the official account page reached “Connect an application” and reported “This application source is unavailable or could not be verified.” The page's source lookup returned HTTP 400. The official Realm endpoint returned `RUNTIME_CLIENT_NOT_ADMITTED` for `io.github.nimiplatform.mealie.web.dev`. The request used the declared callback `https://mealie.localhost:4506/`. Registry main at `93535c79` had no Mealie product or source record. On the supervised PC kitchen, Link browser opened an empty code field with approval disabled. Its Home used the local Realm. Web source consent, operation grants, PC approval, kitchen reads and writes, reconnect, revocation and account isolation remain unverified. Hosted Web and Catalog installation also remain unverified.
- **Platform candidate:** An isolated copy of this App passed `nimi-app check` with SDK `0.24.0-rc.15`, Kit `0.24.0-rc.27` and its matching source-local-development macOS native archive. The macOS build completed, and its frozen worker started and stopped. The Vue companion built without React in its bundle. These checks do not change this fork’s pins or cover Windows. The Kit fix is `nimiplatform/nimi@79f81b24e`; the App Tools Nuxt check is `nimiplatform/nimi@09a97169b`.

Before publication, verify both native installs on ordinary machines and the Hosted Web kitchen on an authorized PC. The public npm registry again returned E404 for App Tools `0.16.0-rc.25` on December 2, 2026. Use a new version for changed package bytes. Provide the corresponding source and redistribution notices for the exact fork and its bundled media tools.

## Support

For a kitchen access problem, check the Mealie account and household on the PC, then the Nimi model or Web source grant in Home. After a disconnected write, look in the recipe box, meal plan or shopping list before repeating the action. Back up the kitchen before moving or removing it; uninstalling the Nimi package does not erase App-owned kitchen data. [Fork issues](https://github.com/nimiplatform/mealie/issues) · [Upstream kitchen documentation](https://docs.mealie.io/).

## Key Features
- Recipe imports: Create recipes, by **importing from a URL** or entering data manually
- Meal Planner: Use the **Meal Planner** to plan your what you'll cook for the next week
- Shopping List: Put the necessary ingredients on your **Shopping List**, organised into sections of your local supermarket
- Cookbooks: Group recipes into **Cookbooks** based on your own criteria
- Docker: Easy **Docker** deployment
- Localisation: **Translations** for 35+ languages

<!-- CONTRIBUTING -->
## Contributing

Contributions are what make the open source community such an amazing place to learn, inspire, and create. Any contributions you make are **greatly appreciated**. If you're going to be working on the code-base, you'll want to use the nightly documentation to ensure you get the latest information.

- See the [Contributors Guide](https://nightly.mealie.io/contributors/developers-guide/code-contributions/) for help getting started.
- We use [VSCode Dev Containers](https://code.visualstudio.com/docs/remote/containers) to make it easy for contributors to get started!

If you are not a coder, you can still contribute financially. Financial contributions help me prioritize working on this project over others and helps me know that there is a real demand for project development.

<a href="https://www.buymeacoffee.com/haykot" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-green.png" alt="Buy Me A Coffee" style="height: 30px !important;width: 107px !important;" ></a>

### Translations

Translations can be a great way for **non-coders** to contribute to the project. We use [Crowdin](https://crowdin.com/project/mealie) to allow several contributors to work on translating Mealie. You can simply help by voting for your preferred translations, or even by completely translating Mealie into a new language.

For more information, check out the translation page on the [contributor's guide](https://nightly.mealie.io/contributors/translating/).

<!-- LICENSE -->
## License
Distributed under the AGPL License. See `LICENSE` for more information.


## Sponsors

Huge thanks to all the sponsors of this project on [Github Sponsors](https://github.com/sponsors/hay-kot) and Buy Me a Coffee. Without you, this project would surely not be possible.

Thanks to Depot for providing build instances for our Docker image builds.

[![Built with Depot](https://depot.dev/badges/built-with-depot.svg)](https://depot.dev?utm_source=Mealie)



<!-- MARKDOWN LINKS & IMAGES -->
<!-- https://www.markdownguide.org/basic-syntax/#reference-style-links -->
[contributors-shield]: https://img.shields.io/github/contributors/mealie-recipes/mealie.svg?style=flat-square
[docker-pull]: https://img.shields.io/docker/pulls/hkotel/mealie?style=flat-square
[docker-url]: https://hub.docker.com/r/hkotel/mealie
[ghcr-pulls]: https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fipitio.github.io%2Fbackage%2Fmealie-recipes%2Fmealie%2Fmealie.json&query=%24.downloads&style=flat-square&label=ghcr%20pulls
[ghcr-url]: https://github.com/mealie-recipes/mealie/pkgs/container/mealie
[contributors-url]: https://github.com/mealie-recipes/mealie/graphs/contributors
[stars-shield]: https://img.shields.io/github/stars/mealie-recipes/mealie.svg?style=flat-square
[stars-url]: https://github.com/mealie-recipes/mealie/stargazers
[issues-shield]: https://img.shields.io/github/issues/mealie-recipes/mealie.svg?style=flat-square
[issues-url]: https://github.com/mealie-recipes/mealie/issues
[latest-release-shield]: https://img.shields.io/github/v/release/mealie-recipes/mealie?style=flat-square&label=latest%20release
[latest-release-url]: https://github.com/mealie-recipes/mealie/releases
[license-shield]: https://img.shields.io/github/license/mealie-recipes/mealie.svg?style=flat-square
[license-url]: https://github.com/mealie-recipes/mealie/blob/mealie-next/LICENSE
[linkedin-shield]: https://img.shields.io/badge/-LinkedIn-black.svg?style=flat-square&logo=linkedin&colorB=555
[linkedin-url]: https://linkedin.com/in/hay-kot
[product-screenshot]: docs/docs/assets/img/home_screenshot.png
