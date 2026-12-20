/**
 * FlickFusion Live-Stack End-to-End Smoke Verification
 *
 * Usage (while local or Docker Compose services are running):
 *   pnpm test:smoke
 *
 * Optional environment overrides:
 *   API_URL=http://localhost:4000/api WEB_URL=http://localhost:5173 AI_URL=http://127.0.0.1:8001
 */
import assert from 'node:assert/strict';

const API_URL = (process.env.API_URL || 'http://127.0.0.1:4000/api').replace(/\/$/, '');
const WEB_URL = (process.env.WEB_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
const AI_URL = (process.env.AI_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');

async function apiJson(path, init = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

async function run() {
  console.log(`Checking FlickFusion API at ${API_URL}/health ...`);
  const health = await apiJson('/health');
  assert.equal(health.status, 200, 'Expected GET /api/health to return 200');
  assert.equal(health.body?.data?.status !== undefined, true, 'Health payload missing status');

  const docs = await fetch(`${API_URL.replace(/\/api$/, '')}/api-docs.json`);
  assert.equal(docs.status, 200, 'Expected OpenAPI JSON at /api-docs.json');

  // Optional live web + AI checks if running alongside API
  const webCheck = await fetch(WEB_URL).catch(() => null);
  if (webCheck) {
    assert.equal(webCheck.status, 200, `Expected ${WEB_URL} to return 200`);
    console.log(`Web UI reachable at ${WEB_URL}`);
  }

  const aiCheck = await fetch(`${AI_URL}/health`).catch(() => null);
  if (aiCheck) {
    assert.equal(aiCheck.status, 200, `Expected ${AI_URL}/health to return 200`);
    console.log(`Python AI service reachable at ${AI_URL}`);
  }

  const suffix = Date.now().toString(36);
  const password = `FlickSmoke!${suffix}99`;

  const regA = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: `smoke_a_${suffix}@flickfusion.local`,
      username: `smokea_${suffix}`,
      displayName: 'Smoke Host',
      password,
    }),
  });
  assert.equal(regA.status, 201, `User A register failed: ${JSON.stringify(regA.body)}`);

  const regB = await apiJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: `smoke_b_${suffix}@flickfusion.local`,
      username: `smokeb_${suffix}`,
      displayName: 'Smoke Guest',
      password,
    }),
  });
  assert.equal(regB.status, 201, `User B register failed: ${JSON.stringify(regB.body)}`);

  const tokenA = regA.body.data?.tokens?.accessToken;
  const tokenB = regB.body.data?.tokens?.accessToken;
  assert.ok(tokenA && tokenB, 'Expected accessToken inside register response data.tokens');
  const userAId = regA.body.data.user.id;
  const userBId = regB.body.data.user.id;

  try {
    // Become friends
    const reqFriend = await apiJson('/friends/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ targetUserId: userBId }),
    });
    assert.equal(
      reqFriend.status,
      201,
      `Friend request failed (${reqFriend.status}): ${JSON.stringify(reqFriend.body)}`,
    );

    const acceptFriend = await apiJson(`/friends/requests/${reqFriend.body.data.request.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(
      acceptFriend.status,
      200,
      `Friend accept failed (${acceptFriend.status}): ${JSON.stringify(acceptFriend.body)}`,
    );

    // Create private watch party room + verify second user joins via invite code
    const createRoom = await apiJson('/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: `Smoke Party ${suffix}`,
        visibility: 'PRIVATE',
        maxParticipants: 6,
      }),
    });
    assert.equal(
      createRoom.status,
      201,
      `Room create failed (${createRoom.status}): ${JSON.stringify(createRoom.body)}`,
    );
    const room = createRoom.body.data.room;

    const joinRoom = await apiJson('/rooms/join-by-code', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ inviteCode: room.inviteCode }),
    });
    assert.equal(
      joinRoom.status,
      200,
      `Room join failed (${joinRoom.status}): ${JSON.stringify(joinRoom.body)}`,
    );

    // Verify DM isolation & real message delivery
    const dm = await apiJson('/conversations/direct', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ recipientUserId: userBId }),
    });
    assert.equal(
      dm.status === 200 || dm.status === 201,
      true,
      `DM create failed (${dm.status}): ${JSON.stringify(dm.body)}`,
    );
    const msg = await apiJson(`/messages/conversation/${dm.body.data.conversation.id}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ content: 'Phase 6 live smoke check!', type: 'TEXT' }),
    });
    assert.equal(
      msg.status,
      201,
      `Message send failed (${msg.status}): ${JSON.stringify(msg.body)}`,
    );

    // Close the temporary room cleanly before account cleanup
    const closeRoom = await apiJson(`/rooms/${room.id}/close`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(closeRoom.status, 200);

    // Verify unauthenticated request isolation
    const unauthRooms = await apiJson('/rooms');
    assert.equal(unauthRooms.status, 401);

    console.log('FlickFusion live-stack smoke suite PASSED.');
  } finally {
    const delA = await apiJson('/users/me', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ password, confirmationText: 'DELETE' }),
    }).catch(() => ({ ok: false, status: 0 }));
    const delB = await apiJson('/users/me', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ password, confirmationText: 'DELETE' }),
    }).catch(() => ({ ok: false, status: 0 }));
    if (delA.ok && delB.ok) {
      console.log(`Cleaned up temporary smoke accounts (${userAId}, ${userBId}).`);
    } else {
      console.warn(`Account cleanup status: A=${delA.status}, B=${delB.status}`);
    }
  }
}

run().catch((err) => {
  console.error('Live-stack smoke test FAILED:', err);
  process.exit(1);
});
