# Hala Chat Mobile (React Native • Expo Prebuild / Dev Client)

Standalone React Native foundation for **Hala Chat** (`com.halachat.app`), built with New Architecture + Hermes, local-first SQLite, byte-for-byte compatible `e2ee:v1:` encryption, and a **Zero-Waste CI** setup.

## Connecting to Your New GitHub Repository
1. Create a new empty repository on GitHub (leaving your existing `isolutions365/hala-chat` repo untouched).
2. Copy or push the contents of `apps/mobile/` as the root of your new repository.
3. Add these GitHub Actions Secrets in the new repo (same values as your existing repo so Firebase, Google Maps, Auth SHA-1, and E2EE continue working):
   - `GOOGLE_SERVICES_JSON_BASE64`
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`

## Saving GitHub Actions Minutes
- `.github/workflows/mobile-build.yml` **never triggers on normal commits**.
- Go to **Actions → Hala Mobile Build → Run workflow** only when native dependencies change (`dev-client-apk`, `preview-apk`, or `playstore-aab`).
- Alternatively, run `npx eas build --profile development --platform android` using Expo EAS Free Tier (`eas.json`) to avoid spending GitHub Actions minutes altogether, then deliver JS/UI updates over Metro or `eas update`.
