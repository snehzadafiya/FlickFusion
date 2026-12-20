import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { mobileApiClient } from './api';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
} catch {
  // Ignore handler setup failure in constrained preview runtimes
}

export interface PushRegistrationResult {
  registered: boolean;
  token?: string;
  reason?: string;
}

export function isExpoGoRuntime(): boolean {
  return Constants.executionEnvironment === 'storeClient';
}

export async function registerMobilePushNotifications(): Promise<PushRegistrationResult> {
  if (isExpoGoRuntime()) {
    return {
      registered: false,
      reason:
        'In-app Socket.IO notifications active. Remote Android push tokens require an EAS Development Build.',
    };
  }

  try {
    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== 'granted') {
      return { registered: false, reason: 'Notification permission was not granted.' };
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'FlickFusion Alerts',
        importance: Notifications.AndroidImportance.MAX,
      });
    }

    const extra = Constants.expoConfig?.extra as
      | { eas?: { projectId?: string } }
      | undefined;
    const projectId = extra?.eas?.projectId ?? process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;
    if (!projectId) {
      return {
        registered: false,
        reason: 'Set EXPO_PUBLIC_EXPO_PROJECT_ID or app.json extra.eas.projectId for Expo Push.',
      };
    }

    const pushToken = await Notifications.getExpoPushTokenAsync({ projectId });
    await mobileApiClient.devices.registerPushToken({ pushToken: pushToken.data });
    return { registered: true, token: pushToken.data };
  } catch (err) {
    return {
      registered: false,
      reason: err instanceof Error ? err.message : 'Unable to register Expo push token.',
    };
  }
}
