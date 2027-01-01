import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';

const application = requireOptionalNativeModule<{ nativeApplicationVersion?: string; nativeBuildVersion?: string }>('ExpoApplication');
export const applicationVersion = application?.nativeApplicationVersion ?? Constants.expoConfig?.version ?? 'unavailable';
export const applicationBuild = application?.nativeBuildVersion ?? String(Constants.expoConfig?.android?.versionCode ?? 'unavailable');
