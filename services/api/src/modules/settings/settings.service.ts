import type { UpdateSettingsInput } from '@flickfusion/validation';
import { toUserPreferenceDto } from '../../lib/dto.js';
import { prisma } from '../../lib/prisma.js';

export async function getUserSettings(userId: string) {
  const pref = await prisma.userPreference.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });

  return { preferences: toUserPreferenceDto(pref) };
}

export async function updateUserSettings(userId: string, input: UpdateSettingsInput) {
  const pref = await prisma.userPreference.upsert({
    where: { userId },
    update: input,
    create: {
      userId,
      ...input,
    },
  });

  return { preferences: toUserPreferenceDto(pref) };
}
