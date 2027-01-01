# Welcome to your Expo app 👋

## Windows local Android debug build

With the existing Android SDK, CMake 3.22.1, JDK and project dependencies installed, place the official [Ninja 1.12.1 Windows archive](https://github.com/ninja-build/ninja/releases/download/v1.12.1/ninja-win.zip) at `.expo/mobile-tools/ninja-1.12.1/ninja-win.zip`. Its SHA-256 must be `f550fec705b6d6ff58f2db3c374c2277a37691678d6aba463adcbb129108467a`. Then run:

```powershell
npm run android:local-build
```

The command verifies the archive and binary, copies the SDK's CMake into `.expo/mobile-tools`, and selects that local copy only for the build. It restores an existing `android/local.properties` after the build and refuses to overwrite an existing `cmake.dir` setting. It builds an offline ARM64 debug APK; the SDK and its Ninja are not modified. A valid configured Maps key and the existing development-client setup are still needed for device map testing.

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

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
