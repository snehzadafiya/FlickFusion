import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { defaultState } from '../config.js';
import { isPathInsideAuthorizedFolders } from '../scanner.js';
import { createMediaHostApp } from '../server.js';

describe('@flickfusion/media-host', () => {
  it('prevents path traversal outside explicitly authorized folders', () => {
    const allowed = ['C:\\Users\\demo\\Videos\\Movies'];
    expect(isPathInsideAuthorizedFolders('C:\\Users\\demo\\Videos\\Movies\\film.mp4', allowed)).toBe(
      true,
    );
    expect(
      isPathInsideAuthorizedFolders('C:\\Users\\demo\\Videos\\Movies\\..\\Secrets\\key.mp4', allowed),
    ).toBe(false);
    expect(isPathInsideAuthorizedFolders('C:\\Windows\\System32\\cmd.exe', allowed)).toBe(false);
  });

  it('serves dashboard, LAN info, and rejects unauthorized stream requests', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-host-test-'));
    const state = {
      ...defaultState(),
      authorizedFolders: [tmpDir],
      indexedEntries: {
        demo123: {
          relativeKey: 'demo123',
          absPath: path.join(tmpDir, 'sample.mp4'),
          title: 'Sample',
          durationSec: 10,
          mimeType: 'video/mp4',
          containerFormat: 'mp4',
          videoCodec: 'h264',
          audioCodec: 'aac',
          width: 1280,
          height: 720,
          bitrateKbps: 1000,
          fileSizeBytes: 1024,
          thumbnailFileName: null,
          subtitleFiles: [],
        },
      },
    };

    const { app } = await createMediaHostApp(state);

    const lan = await request(app).get('/lan-info');
    expect(lan.status).toBe(200);
    expect(lan.body.service).toBe('@flickfusion/media-host');

    const unauth = await request(app).get('/stream/demo123');
    expect(unauth.status).toBe(401);

    const unauthHls = await request(app).get('/hls/demo123/master.m3u8');
    expect(unauthHls.status).toBe(401);

    const unauthSubs = await request(app).get('/subtitles/demo123/0');
    expect(unauthSubs.status).toBe(401);

    await fs.rm(tmpDir, { recursive: true, force: true });
  });
});
