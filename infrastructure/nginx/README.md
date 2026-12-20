# FlickFusion Nginx Reverse Proxy

[nginx.conf](./nginx.conf) serves the production Vite web bundle from `apps/web/dist` and reverse-proxies backend traffic to `api:4000`:

- `/api/stream/`: passes HTTP `Range` / `If-Range` headers with `proxy_buffering off` so byte-range MP4 seeking, HLS playback, and outbound `/host-relay` chunks stream without memory buffering.
- `/api/`: proxies REST endpoints (`client_max_body_size 2048m` with `proxy_request_buffering off` for large personal media uploads).
- `/socket.io/`: configures `Upgrade` / `Connection "upgrade"` and 1-hour read timeouts for Watch Party sync, live messaging, WebRTC signaling, and desktop host `/host-relay` tunnels.
- `/assets/`: serves content-hashed Vite bundles with immutable caching, while `index.html` uses `no-cache`.

For public HTTPS deployments, terminate TLS in front of Nginx (Caddy, Cloudflare Tunnel, AWS ALB, or Certbot SSL server block on port `443`) so WebRTC microphone capture (`getUserMedia`) works in mobile and desktop browsers.
