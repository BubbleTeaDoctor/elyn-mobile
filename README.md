# Elyn Wester — Mobile PWA

Mobile WebGL 2 character workbench derived from Elyn V8.3. GitHub Pages deploys the docs/ directory. Camera and microphone processing happens locally; this version does not send pose data to a desktop server. First installation requires HTTPS and internet; after offline caching, smartphone runtime and permissions still need real-device verification.

Program license follows LangCore Live2D Studio (AGPL-3.0; see docs/LICENSE-AGPL.txt and source/studio/LICENSE). The character artwork is separate from the software license; publication does not grant a separate artwork reuse license. Corresponding program source is in source/. The 28 runtime textures are embedded in docs/art.js and are used directly when rebuilding; original portrait and reference artwork and standalone layer PNGs are not distributed. To rebuild the app runtime: Node.js 22+, pnpm --dir source/studio/elyn83 install --frozen-lockfile; node source/studio/elyn83/build.mjs. Then copy source/player/v83/app.js and art.js into docs/; keep the mobile app shell, manifest and service worker in docs/.

Face capture update: calibrated local eye and lip landmark apertures, complete closure, and camera-priority mouth timing. Run node source/studio/elyn83/check-capture.mjs for device-free regression tests.
