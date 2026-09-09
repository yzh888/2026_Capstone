# Workshop AI Mobile

Expo SDK 54 / React Native client for the Workshop AI authentication flow.

## Authentication setup

Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_API_BASE_URL`, then start the backend and run `npm start`. Use `http://10.0.2.2:3001/api/v1` for the Android emulator, `http://localhost:3001/api/v1` for the iOS simulator, or the development computer's LAN IP for a physical device.

Tokens are stored with Expo SecureStore on iOS/Android.

## Google Sign-In

Google Sign-In is implemented using
`@react-native-google-signin/google-signin`.

Because this package contains native code, it cannot run in Expo Go.
Use an Android or iOS development build.

### Android setup

1. Copy `.env.example` to `.env.local`.
2. Set `EXPO_PUBLIC_API_BASE_URL`.
3. Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
4. Create an Android OAuth Client using:
   - Package: `com.mygroup.workshopai`
   - The developer machine's debug SHA-1
5. Run:

   ```cmd
   npm ci
   npx expo-doctor
   npm run android

## Expo project

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
