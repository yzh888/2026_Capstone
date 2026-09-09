# Google OAuth Local Development Setup

This document explains how to configure Google Sign-In for Workshop AI, including:

- Web Google OAuth
- Native Android Google Sign-In
- Backend environment variables
- Mobile environment variables
- Android SHA-1 registration
- Expo Development Builds
- Common troubleshooting steps

> Android Google Sign-In has been successfully tested using an Android emulator.  
> iOS Google Sign-In has not yet been tested on a physical device or iOS Simulator.

---

## 1. Current Support Status

| Platform | Status | Test method |
|---|---|---|
| Web | Implemented | Web browser |
| Android | Implemented and tested | Android Development Build |
| iOS | Partially configured but not tested | iOS Development Build required |
| Expo Go | Native Google Sign-In is not supported | Not applicable |

The Mobile application uses:

```text
@react-native-google-signin/google-signin
```

This package contains native Android and iOS code. Therefore, Google Sign-In cannot run inside the standard Expo Go application.

Use one of the following instead:

```text
npx expo run:android
npx expo run:ios
EAS Development Build
```

---

## 2. Current Technology Versions

The Mobile application currently uses:

```text
Expo SDK 54
React Native 0.81.5
expo-dev-client
@react-native-google-signin/google-signin
```

Install the locked dependency versions with:

```cmd
npm ci
```

Do not run the following unless the whole team has agreed to upgrade Expo:

```cmd
npm install expo@latest
```

Running that command may upgrade the project to another Expo SDK version and create incompatible dependency changes.

---

## 3. How Google Sign-In Works

### Web authentication flow

```text
Web Browser
    ↓
Workshop AI Backend
    ↓
Google OAuth authorization page
    ↓
Backend Google callback
    ↓
Workshop AI Web callback page
```

The Web application uses the Google OAuth Authorization Code Flow.

### Android authentication flow

```text
Android App
    ↓
Native Google Sign-In
    ↓
Google ID Token
    ↓
Workshop AI Backend
    ↓
Backend verifies the ID Token
    ↓
Workshop AI access token and refresh token
```

The Android application must never receive or store the Google Web Client Secret.

---

## 4. OAuth Client Configuration Map

| Configuration | Used by | Secret |
|---|---|---:|
| Google Web Client ID | Backend | No |
| Google Web Client ID | Mobile | No |
| Google Web Client Secret | Backend only | Yes |
| Google Android Client | Google Cloud configuration | No |
| Android package name | `mobile/app.json` | No |
| Android SHA-1 | Google Cloud configuration | No |

The most important requirement is:

```text
Backend GOOGLE_CLIENT_ID
            =
Mobile EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
```

These variables must contain the same Google Web OAuth Client ID.

The Backend uses this Client ID as the expected audience when verifying the Google ID Token submitted by the Android application.

---

## 5. Prerequisites

Install the following before beginning:

- Node.js
- npm
- Git
- Docker Desktop or a local PostgreSQL installation
- Android Studio
- Android SDK
- Android Emulator
- A Google account
- Access to Google Cloud Console

Verify that the required command-line tools are available:

```cmd
node --version
npm --version
git --version
adb --version
```

---

## 6. Create a Google Cloud Project

1. Sign in to Google Cloud Console.
2. Create a new Google Cloud project or select the team’s existing project.
3. Open Google Auth Platform.
4. Complete the Branding configuration:
   - Application name
   - User support email
   - Developer contact email
5. Configure the Audience.
6. During development, the application can remain External and in Testing mode.
7. Add the developers’ Google accounts under Test users.
8. Under Data Access, add only the following scopes:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`

The application does not require Google Drive, Google Calendar, or other additional Google permissions.

---

## 7. Create the Web OAuth Client

Both the Web application and Mobile application require a Web OAuth Client.

In Google Auth Platform:

1. Open Clients.
2. Select Create Client.
3. Select the following application type:

```text
Web application
```

4. Enter a descriptive name, for example:

```text
Workshop AI Web Backend
```

5. Add the following Authorized redirect URI:

```text
http://localhost:3001/api/v1/auth/google/callback
```

The redirect URI must match exactly, including:

- Protocol: `http`
- Host: `localhost`
- Port: `3001`
- Path: `/api/v1/auth/google/callback`

Do not substitute it with any of the following:

```text
http://127.0.0.1:3001/api/v1/auth/google/callback
http://localhost:3000/api/v1/auth/google/callback
http://localhost:3001/auth/google/callback
```

After creating the client, save:

- Web Client ID
- Web Client Secret

A Web Client ID usually looks like:

```text
123456789-example.apps.googleusercontent.com
```

---

## 8. Configure Backend Environment Variables

Open the Backend directory:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\backend
```

Copy the example environment file:

```cmd
copy .env.example .env
```

Open:

```text
backend/.env
```

Add or update the following values:

```env
# Application
NODE_ENV=development
PORT=3001
CORS_ORIGINS=http://localhost:3000
FRONTEND_URL=http://localhost:3000

# Google OAuth
GOOGLE_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=YOUR_WEB_CLIENT_SECRET
GOOGLE_REDIRECT_URI=http://localhost:3001/api/v1/auth/google/callback
```

Example:

```env
GOOGLE_CLIENT_ID=123456789-example.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_real_client_secret
GOOGLE_REDIRECT_URI=http://localhost:3001/api/v1/auth/google/callback
```

Important security rules:

- `GOOGLE_CLIENT_SECRET` is confidential.
- Never place a real Client Secret in `.env.example`.
- Never commit `backend/.env`.
- Never place the Client Secret in the Mobile application.
- Never expose the Client Secret in public messages or screenshots.

---

## 9. Create the Android OAuth Client

In addition to the Web Client, an Android OAuth Client must be created.

The Android Client verifies:

- The Android package name
- The SHA-1 fingerprint of the APK signing certificate

The current Android package name is:

```text
com.mygroup.workshopai
```

It must match the value in `mobile/app.json`:

```json
{
  "expo": {
    "android": {
      "package": "com.mygroup.workshopai"
    }
  }
}
```

---

## 10. Obtain the Android Debug SHA-1

First, make sure the Android native project has been generated.

Open the Mobile directory:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\mobile
```

If the `android` directory does not exist, generate it:

```cmd
npx expo prebuild --platform android
```

Run the Gradle signing report:

```cmd
android\gradlew.bat signingReport
```

Find the following section in the command output:

```text
Variant: debug
Config: debug
SHA1: XX:XX:XX:XX:XX:XX:...
```

Copy the SHA-1 value associated with the `debug` variant.

Do not accidentally use:

- SHA-256
- A release SHA-1
- A SHA-1 generated for another project

The SHA-1 can also be viewed with Java keytool:

```cmd
keytool -list -v -keystore "%USERPROFILE%\.android\debug.keystore" -alias androiddebugkey -storepass android -keypass android
```

---

## 11. Register the Android Client in Google Cloud

In Google Auth Platform:

1. Open Clients.
2. Select Create Client.
3. Select the following application type:

```text
Android
```

4. Enter a descriptive name, for example:

```text
Workshop AI Android Debug - Developer Name
```

5. Enter the package name:

```text
com.mygroup.workshopai
```

6. Enter the developer’s Debug SHA-1.
7. Save the client.

Different developers commonly have different Debug SHA-1 fingerprints.

The team can create multiple Android OAuth Clients in the same Google Cloud project:

```text
Workshop AI Android Debug - Alice
Workshop AI Android Debug - Bob
Workshop AI Android Debug - Charlie
```

These Android Clients may use the same package name with different SHA-1 fingerprints.

Do not change the shared Android package name for individual developers.

---

## 12. Configure Mobile Environment Variables

Open the Mobile directory:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\mobile
```

Copy the example environment file:

```cmd
copy .env.example .env.local
```

Open:

```text
mobile/.env.local
```

For an Android emulator, configure:

```env
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001/api/v1
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

Example:

```env
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001/api/v1
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=123456789-example.apps.googleusercontent.com
```

The following values must be identical:

```text
Mobile EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
Backend GOOGLE_CLIENT_ID
```

Do not use an Android Client ID for `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. This variable requires the Web Client ID.

---

## 13. API Addresses for Different Devices

### Android Emulator

Use:

```env
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001/api/v1
```

`10.0.2.2` is the special Android Emulator address used to access the development computer’s localhost.

Do not use the following in an Android Emulator:

```env
EXPO_PUBLIC_API_BASE_URL=http://localhost:3001/api/v1
```

Inside the emulator, `localhost` refers to the emulator itself.

### iOS Simulator

Use:

```env
EXPO_PUBLIC_API_BASE_URL=http://localhost:3001/api/v1
```

The iOS Simulator requires macOS.

### Physical Android or iOS Device

Use the development computer’s LAN IP address:

```env
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:3001/api/v1
```

The computer and phone must be able to communicate, normally by connecting to the same Wi-Fi network.

Windows Firewall must also allow connections to the Backend port.

---

## 14. Verify `app.json`

Open:

```text
mobile/app.json
```

Confirm that it contains the required configuration:

```json
{
  "expo": {
    "scheme": "workshop-ai",
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.mygroup.workshopai"
    },
    "android": {
      "package": "com.mygroup.workshopai"
    },
    "plugins": [
      "expo-router",
      "expo-secure-store",
      "@react-native-google-signin/google-signin"
    ]
  }
}
```

Keep any other existing Expo configuration.

The current implementation does not use Firebase Authentication. Therefore, it does not currently require:

```text
google-services.json
GoogleService-Info.plist
```

Do not copy these files from another application.

---

## 15. Install Backend Dependencies

Open the Backend directory:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\backend
```

Install the locked dependency versions:

```cmd
npm ci
```

Do not delete or ignore `package-lock.json`.

---

## 16. Start the Backend and Database

Choose one of the following approaches.

### Option A: Run the API and database with Docker

Open the directory containing `docker-compose.yml`:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\backend
docker compose up -d --build
```

Check the container status:

```cmd
docker compose ps
```

The output should show containers similar to:

```text
api-1    running
db-1     running
```

View API logs:

```cmd
docker compose logs -f api
```

If Docker `api-1` is already running, do not also run:

```cmd
npm run dev
```

Both processes would attempt to use port `3001`.

### Option B: Run only the database with Docker

If Docker is only running PostgreSQL, start the Backend locally:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\backend
npm run dev
```

The Backend normally runs at:

```text
http://localhost:3001
```

Test the health endpoint:

```text
http://localhost:3001/api/v1/health
```

---

## 17. Install Mobile Dependencies

Open the Mobile directory:

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\mobile
```

Install dependencies:

```cmd
npm ci
```

Validate the Expo project:

```cmd
npx expo-doctor
```

Run lint:

```cmd
npx eslint . --no-cache
```

Inspect the important dependency versions:

```cmd
npm ls expo react-native expo-dev-client @react-native-google-signin/google-signin
```

Expected major versions:

```text
expo 54.x
react-native 0.81.x
expo-dev-client 6.x
@react-native-google-signin/google-signin 16.x
```

---

## 18. Build the Android Development Client

Google Sign-In contains native code. The first run therefore requires an Android Development Build.

Start an Android Emulator in Android Studio, then run:

```cmd
npm run android
```

This command uses:

```text
expo run:android
```

It will:

1. Generate or update the Android native project.
2. Invoke Gradle.
3. Build a Development Client containing Google Sign-In.
4. Install the application on the Android Emulator.
5. Start Metro.
6. Open Workshop AI.

The first native build may take several minutes.

---

## 19. Changes That Require a Rebuild

Run the following again after changing native configuration:

```cmd
npm run android
```

A rebuild is required after:

- Upgrading or downgrading Expo SDK
- Installing or removing a native dependency
- Changing `app.json` plugins
- Changing the Android package name
- Changing native Android files
- Changing native Google Sign-In configuration

If the Android directory was generated using another Expo SDK, regenerate it:

```cmd
npx expo prebuild --clean --platform android
npm run android
```

Warning:

```text
npx expo prebuild --clean
```

deletes and regenerates native project directories.

If the team has made manual changes inside `android`, preserve those changes or migrate them into an Expo config plugin before running the clean command.

If only React, TypeScript, styles, or API logic changed, a native rebuild is not required. Start Metro with:

```cmd
npx expo start --dev-client
```

---

## 20. Verify Google Sign-In

After configuration:

1. Start PostgreSQL.
2. Start the Backend API.
3. Start the Android Emulator.
4. Run `npm run android`.
5. Open Workshop AI.
6. Press the Google Sign-In button.
7. Select a Google test account.
8. Confirm that the application returns to Workshop AI.
9. Confirm that the application displays the authenticated user.
10. Log out.
11. Sign in again with the same Google account.
12. Confirm that a duplicate user is not created.

Relevant database tables include:

```text
users
auth_accounts
user_roles
refresh_tokens
```

A Google authentication record should normally appear in `auth_accounts` with:

```text
provider = google
```

---

## 21. Troubleshooting

### 21.1 `DEVELOPER_ERROR`

Common causes include:

- Incorrect Android package name
- Incorrect SHA-1
- The current developer’s Debug SHA-1 is not registered
- An Android OAuth Client was not created
- The Android Client belongs to another Google Cloud project
- The application was not rebuilt after changing native configuration
- Google Cloud configuration changes have not finished propagating

Confirm the package name:

```text
com.mygroup.workshopai
```

Generate the signing report again:

```cmd
android\gradlew.bat signingReport
```

After correcting the configuration, rebuild the application:

```cmd
npx expo prebuild --clean --platform android
npm run android
```

---

### 21.2 `INVALID_GOOGLE_ID_TOKEN`

Confirm that the following values are identical:

```text
Backend GOOGLE_CLIENT_ID
Mobile EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
```

Both values must use the Web OAuth Client ID.

Do not use the Android OAuth Client ID for:

```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
```

---

### 21.3 `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is not configured`

Confirm that the following file exists:

```text
mobile/.env.local
```

It must contain:

```env
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=YOUR_WEB_CLIENT_ID.apps.googleusercontent.com
```

Stop Metro and restart it after changing the environment file.

---

### 21.4 Android Emulator Cannot Connect to the Backend

The Android Emulator must use:

```env
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001/api/v1
```

Confirm that the Backend is running on port `3001`.

Test from the development computer:

```text
http://localhost:3001/api/v1/health
```

If the Backend runs in Docker, check:

```cmd
docker compose ps
```

The API container should publish:

```text
3001:3001
```

---

### 21.5 Google Account Is Not Allowed

If the OAuth application is in Testing mode:

1. Open Google Auth Platform.
2. Open Audience.
3. Confirm that the Google account is listed under Test users.
4. Confirm that the account’s email address is verified.

---

### 21.6 `redirect_uri_mismatch`

Confirm that the Web OAuth Client contains this exact Authorized redirect URI:

```text
http://localhost:3001/api/v1/auth/google/callback
```

Confirm that Backend configuration also contains:

```env
GOOGLE_REDIRECT_URI=http://localhost:3001/api/v1/auth/google/callback
```

The protocol, hostname, port, path, and trailing slash must match.

---

### 21.7 `EADDRINUSE: address already in use`

This means port `3001` is already occupied.

A common cause is running Docker `api-1` and the following command at the same time:

```cmd
npm run dev
```

Use only one Backend API process.

---

### 21.8 Environment Variable Changes Are Not Applied

Stop Metro:

```text
Ctrl+C
```

Restart with a clean Metro cache:

```cmd
npx expo start --dev-client --clear
```

If the changed setting affects native configuration, rebuild:

```cmd
npm run android
```

---

### 21.9 Gradle Build Failure

Stop existing Gradle processes:

```cmd
android\gradlew.bat --stop
```

Check the Expo project:

```cmd
npx expo-doctor
```

If necessary, regenerate the Android project:

```cmd
npx expo prebuild --clean --platform android
npm run android
```

Do not delete manually maintained native code without a backup.

---

## 22. iOS Status

iOS Google Sign-In has not yet been tested on a physical iPhone or iOS Simulator.

Current limitations include:

- The iOS Simulator requires macOS
- Local iOS builds require Xcode
- Google Sign-In requires an iOS OAuth Client
- A physical iPhone build requires signing and a provisioning profile
- The Google iOS URL scheme must be configured

Before claiming full iOS support, the team must:

1. Create an iOS OAuth Client in Google Cloud.
2. Confirm the iOS bundle identifier:

```text
com.mygroup.workshopai
```

3. Configure the Google iOS URL scheme.
4. Update the Google Sign-In Expo plugin configuration.
5. Create an iOS Development Build.
6. Test on an iPhone or iOS Simulator.
7. Verify first-time Google login.
8. Verify repeat Google login.
9. Verify cancellation and error handling.

Until testing is complete, documentation and pull requests should state:

```text
Android Google Sign-In: tested
iOS Google Sign-In: not yet tested
```

---

## 23. Team Credential Management

### Individual local development projects

Each developer may create a separate Google Cloud project and separate OAuth Clients.

Advantages:

- The Web Client Secret does not need to be shared
- Developers cannot accidentally change each other’s configuration
- Each developer can register their own Debug SHA-1

When using separate Google Cloud projects, each developer must use the matching local Web Client ID in both Backend and Mobile environment files.

### Shared team Google Cloud project

If the team uses one shared Google Cloud project:

- Add each developer to the Google Cloud project
- Create an Android OAuth Client for each developer’s Debug SHA-1
- Store the Web Client Secret in a team password manager or secret manager
- Never distribute secrets through Git, screenshots, or public chat
- Use separate OAuth Clients for development and production where possible

---

## 24. Security Rules

Never commit:

```text
backend/.env
mobile/.env.local
Google Web Client Secret
JWT secrets
Database passwords
EAS access tokens
Android JKS signing files
Apple certificates
Apple provisioning profiles
Private keys
```

Safe to commit:

```text
backend/.env.example
mobile/.env.example
Google Client ID placeholders
Android package name
OAuth redirect URI documentation
Setup documentation
eas.json when it represents shared team configuration
```

Although a Google Client ID is not a secret, `.env.example` should normally use a placeholder so that the repository is not tied to one developer’s Google Cloud project.

---

## 25. Pre-Commit Verification

Check Git status:

```cmd
cd /d YOUR_PROJECT_PATH
git status --short
```

Confirm that the following are not being committed:

```text
.env
.env.local
node_modules
node_modules_corrupt_*
android
ios
*.jks
```

Inspect staged files:

```cmd
git diff --cached --stat
git diff --cached
```

Confirm that staged changes do not contain:

- Google Client Secret
- JWT secrets
- Database passwords
- EAS access tokens
- Signing keys

Recommended documentation commit:

```cmd
git commit -m "docs: add Google OAuth setup guide"
```

---

## 26. New Developer Quick Start

### Backend

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\backend
copy .env.example .env
npm ci
```

Edit:

```text
backend/.env
```

Configure:

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:3001/api/v1/auth/google/callback
```

Start Docker:

```cmd
docker compose up -d --build
```

### Mobile

```cmd
cd /d YOUR_PROJECT_PATH\WorkShop-AI\mobile
copy .env.example .env.local
npm ci
npx expo-doctor
```

Edit:

```text
mobile/.env.local
```

Configure:

```env
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3001/api/v1
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=
```

Create an Android OAuth Client with:

```text
Package name: com.mygroup.workshopai
SHA-1: the current developer’s Debug SHA-1
```

Start the Android application:

```cmd
npm run android
```

---

## 27. Final Checklist

- [ ] `backend/.env` has been created
- [ ] `mobile/.env.local` has been created
- [ ] A Google Web OAuth Client has been created
- [ ] The Web Client Secret is configured only in the Backend
- [ ] The authorized Google redirect URI matches exactly
- [ ] Mobile and Backend use the same Web Client ID
- [ ] An Android OAuth Client has been created
- [ ] The Android package name is correct
- [ ] The current developer’s Debug SHA-1 is registered
- [ ] The Google account is listed as a Test user
- [ ] PostgreSQL and the Backend API are running
- [ ] `npm ci` completed successfully
- [ ] `npx expo-doctor` reports no blocking issues
- [ ] The Android Development Build completed successfully
- [ ] First-time Google login works
- [ ] Repeat Google login works
- [ ] No credentials or secrets are staged in Git
- [ ] The pull request states that iOS has not yet been tested