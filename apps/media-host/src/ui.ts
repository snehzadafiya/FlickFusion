export function renderMediaHostDashboardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FlickFusion Windows Media Host</title>
  <style>
    body { margin: 0; font-family: Inter, system-ui, sans-serif; background: #0B0D17; color: #F8FAFC; }
    .wrap { max-width: 980px; margin: 0 auto; padding: 28px 20px 60px; }
    .card { background: #131625; border: 1px solid rgba(148,163,184,0.16); border-radius: 18px; padding: 20px; margin-bottom: 18px; }
    h1 { margin: 0; font-size: 24px; }
    h2 { margin: 0 0 12px; font-size: 16px; color: #F8FAFC; }
    p, li { color: #94A3B8; font-size: 13px; line-height: 1.5; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; background: rgba(139,92,246,0.2); color: #A855F7; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    input { width: 100%; box-sizing: border-box; background: #1C2033; color: #F8FAFC; border: 1px solid rgba(148,163,184,0.2); border-radius: 10px; padding: 9px 12px; font-size: 13px; }
    button { background: linear-gradient(90deg, #8B5CF6, #EC4899); color: #fff; border: 0; border-radius: 10px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }
    button.secondary { background: #1C2033; border: 1px solid rgba(148,163,184,0.2); }
    button.danger { background: rgba(239,68,68,0.2); color: #FCA5A5; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .item { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #1C2033; padding: 10px 12px; border-radius: 12px; margin-top: 8px; }
    code { color: #EC4899; font-size: 12px; }
    #qrBox img { border-radius: 12px; background: #fff; padding: 8px; max-width: 190px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <div>
          <span class="badge">FlickFusion Desktop Media Host</span>
          <h1 style="margin-top:8px">Watch Together. Stay Connected.</h1>
          <p id="statusLine">Loading host status...</p>
        </div>
        <button class="secondary" onclick="refreshAll()">Refresh</button>
      </div>
    </div>

    <div class="card">
      <h2>1. Connect to FlickFusion Account</h2>
      <div class="grid">
        <input id="apiUrl" placeholder="API URL (http://localhost:4000/api)" />
        <input id="identifier" placeholder="Email or username" />
        <input id="password" type="password" placeholder="Password" />
      </div>
      <div class="row" style="margin-top:12px">
        <button onclick="loginAndRegister()">Sign In & Register This PC</button>
        <span id="authMsg" style="font-size:12px;color:#94A3B8"></span>
      </div>
    </div>

    <div class="card">
      <h2>2. Authorized Local Folders (Explicit Permission Only)</h2>
      <p>Only videos inside folders you explicitly add below can be indexed or streamed to your devices.</p>
      <div class="row">
        <input id="folderInput" style="flex:1;min-width:220px" placeholder="C:\\Users\\you\\Videos\\Movies" />
        <button class="secondary" onclick="browseFolder()">Browse Folder (Windows)</button>
        <button onclick="addFolder()">Add Folder</button>
        <button onclick="scanFolders()">Scan & Sync Library</button>
      </div>
      <div id="foldersList" style="margin-top:10px"></div>
    </div>

    <div class="grid">
      <div class="card">
        <h2>3. Pair Mobile Device (QR / Pairing Code)</h2>
        <button onclick="generatePairing()">Generate Pairing Code & QR</button>
        <div id="qrBox" style="margin-top:14px"></div>
      </div>

      <div class="card">
        <h2>4. Connected Devices</h2>
        <div id="devicesList"><p>Connect account to view paired devices.</p></div>
      </div>
    </div>

    <div class="card">
      <h2>5. Indexed Local Videos (<span id="videoCount">0</span>)</h2>
      <div id="videosList"></div>
    </div>
  </div>

  <script>
    async function api(url, opts) {
      const res = await fetch(url, opts);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    }

    async function refreshAll() {
      const info = await api('/local/status');
      document.getElementById('apiUrl').value = info.apiBaseUrl;
      document.getElementById('statusLine').innerHTML =
        'Host: <code>' + info.hostName + '</code> · LAN Stream URL: <code>http://' + info.localIp + ':' + info.port + '</code> · Registered: <code>' + (info.hostId ? 'Yes' : 'No') + '</code>';

      const foldersDiv = document.getElementById('foldersList');
      foldersDiv.innerHTML = info.authorizedFolders.length
        ? info.authorizedFolders.map(f => '<div class="item"><span>' + f + '</span><button class="danger" onclick="removeFolder(\\'' + f.replace(/\\\\/g, '\\\\\\\\') + '\\')">Remove</button></div>').join('')
        : '<p>No folders authorized yet.</p>';

      const entries = Object.values(info.indexedEntries || {});
      document.getElementById('videoCount').textContent = String(entries.length);
      document.getElementById('videosList').innerHTML = entries.length
        ? entries.map(e => '<div class="item"><div><strong>' + e.title + '</strong><p style="margin:2px 0 0">' + (e.containerFormat || 'video') + ' · ' + e.durationSec + 's · ' + (e.width || '?') + 'x' + (e.height || '?') + '</p></div><code>' + e.relativeKey + '</code></div>').join('')
        : '<p>No indexed videos yet. Add a folder and click Scan & Sync Library.</p>';

      if (info.hostId) {
        try {
          const conns = await api('/local/connections');
          const dDiv = document.getElementById('devicesList');
          dDiv.innerHTML = conns.connections.length
            ? conns.connections.map(c => '<div class="item"><div><strong>' + c.deviceName + '</strong><p style="margin:2px 0 0">' + c.platform + ' · ' + (c.clientIp || 'LAN') + '</p></div><button class="danger" onclick="disconnectDevice(\\'' + c.id + '\\')">Disconnect</button></div>').join('')
            : '<p>No mobile devices paired right now.</p>';
        } catch {}
      }
    }

    async function loginAndRegister() {
      const msg = document.getElementById('authMsg');
      msg.textContent = 'Signing in...';
      try {
        const res = await api('/local/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            apiBaseUrl: document.getElementById('apiUrl').value,
            emailOrUsername: document.getElementById('identifier').value,
            password: document.getElementById('password').value,
          }),
        });
        msg.textContent = 'Connected as ' + res.username + ' (Host ID: ' + res.hostId + ')';
        await refreshAll();
      } catch (err) {
        msg.textContent = err.message;
      }
    }

    async function browseFolder() {
      try {
        const res = await api('/local/pick-folder', { method: 'POST' });
        if (res.folderPath) {
          document.getElementById('folderInput').value = res.folderPath;
        }
      } catch (err) {
        alert(err.message);
      }
    }

    async function addFolder() {
      const folderPath = document.getElementById('folderInput').value.trim();
      if (!folderPath) return;
      try {
        await api('/local/folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folderPath }),
        });
        document.getElementById('folderInput').value = '';
        await refreshAll();
      } catch (err) {
        alert(err.message);
      }
    }

    async function removeFolder(folderPath) {
      await api('/local/folders', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath }),
      });
      await refreshAll();
    }

    async function scanFolders() {
      const res = await api('/local/scan', { method: 'POST' });
      alert('Scanned ' + res.localCount + ' video(s). Synced to FlickFusion API: ' + res.syncedCount);
      await refreshAll();
    }

    async function generatePairing() {
      try {
        const res = await api('/local/pairing-code', { method: 'POST' });
        document.getElementById('qrBox').innerHTML =
          '<img src="' + res.qrDataUrl + '" alt="Pairing QR" />' +
          '<p>Pairing Code: <code>' + res.pairingCode + '</code></p>' +
          '<p>Manual LAN IP Fallback: <code>http://' + res.localIp + ':' + res.port + '</code></p>';
      } catch (err) {
        alert(err.message);
      }
    }

    async function disconnectDevice(id) {
      await api('/local/connections/' + encodeURIComponent(id), { method: 'DELETE' });
      await refreshAll();
    }

    refreshAll();
  </script>
</body>
</html>`;
}
