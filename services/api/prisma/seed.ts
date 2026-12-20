import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';

const prisma = new PrismaClient();

async function seed() {
  const demoPasswordHash = await hash('FlickFusionDemo123!', {
    algorithm: 2, // Argon2id
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@flickfusion.local' },
    update: {},
    create: {
      email: 'demo@flickfusion.local',
      username: 'demo_host',
      passwordHash: demoPasswordHash,
      emailVerified: true,
      role: 'USER',
      profile: {
        create: {
          displayName: 'Maya Chen (Demo)',
          bio: 'Sci-fi curator & weekend watch party host. Watch Together. Stay Connected.',
          presenceStatus: 'ONLINE',
          lastSeenAt: new Date(),
        },
      },
      preferences: {
        create: {
          profileVisibility: 'PUBLIC',
          showWatchHistory: true,
          showOnlineStatus: true,
          allowFriendRequests: true,
          preferredSubtitleLang: 'en',
        },
      },
    },
  });

  const secondUser = await prisma.user.upsert({
    where: { email: 'alex@flickfusion.local' },
    update: {},
    create: {
      email: 'alex@flickfusion.local',
      username: 'alex_cinema',
      passwordHash: demoPasswordHash,
      emailVerified: true,
      role: 'USER',
      profile: {
        create: {
          displayName: 'Alex Rivera (Demo)',
          bio: 'Indie short films & synchronized Friday movie nights.',
          presenceStatus: 'AWAY',
          lastSeenAt: new Date(),
        },
      },
      preferences: {
        create: {
          profileVisibility: 'FRIENDS_ONLY',
          showWatchHistory: false,
          showOnlineStatus: true,
          allowFriendRequests: true,
          preferredSubtitleLang: 'en',
        },
      },
    },
  });

  // Sample development media entries (clearly flagged isSampleDemo: true)
  const existingSample = await prisma.media.findFirst({
    where: { ownerId: demoUser.id, isSampleDemo: true },
  });

  if (!existingSample) {
    const sampleMedia = await prisma.media.create({
      data: {
        ownerId: demoUser.id,
        title: 'Sintel — Open Source Short Film (Sample)',
        description:
          'Clearly labelled development sample entry from the Blender Foundation open movie archive.',
        mediaType: 'MOVIE',
        durationSec: 888,
        releaseYear: 2010,
        isPrivate: false,
        isSampleDemo: true,
        metadata: {
          create: {
            genres: ['Animation', 'Fantasy', 'Adventure'],
            director: 'Colin Levy',
            language: 'en',
            synopsis:
              'A lone wanderer embarks on a perilous quest to reunite with a young dragon.',
            tags: ['sample', 'open-movie', 'blender'],
          },
        },
        sources: {
          create: {
            sourceType: 'SAMPLE_DEMO',
            filePathOrKey: 'sample/sintel-demo.mp4',
            containerFormat: 'mp4',
            transcodeStatus: 'READY',
          },
        },
      },
    });

    await prisma.collection.create({
      data: {
        ownerId: demoUser.id,
        name: 'Open Cinema Archive (Sample)',
        description: 'Sample collection seeded for local development.',
        items: {
          create: {
            mediaId: sampleMedia.id,
          },
        },
      },
    });
  }

  console.info('Seeded FlickFusion development users:', demoUser.username, secondUser.username);
}

seed()
  .catch((error) => {
    console.error('Failed to seed FlickFusion database:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
