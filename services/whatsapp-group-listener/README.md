# WhatsApp Group Listener (Option B)

Standalone Baileys worker that connects to a WhatsApp account via QR code, listens to configured WhatsApp groups, buffers multi-message saree forwards (images + video + description text) for 90 seconds per sender, and posts them to `commerce-api` (`POST /api/v1/webhooks/whatsapp/ingest`).

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `COMMERCE_API_URL` | Yes | `http://localhost:5050` | Base URL of `commerce-api` (no trailing slash) |
| `WHATSAPP_INGEST_SECRET` | Yes | `""` | Shared secret matching `Commerce:WhatsAppIngestSecret` in `commerce-api` |
| `AUTH_DIR` | No | `./auth_info` | Directory for WhatsApp session keys (mount a persistent volume here on Railway!) |
| `PORT` | No | `8080` | HTTP port for `/health`, `/qr`, and `/groups` |
| `BATCH_WINDOW_MS` | No | `90000` | Debounce window in ms before flushing a sender's batch |
| `ALLOWED_GROUP_JIDS` | No | `""` | Optional comma-separated list of Group JIDs to restrict locally (otherwise `commerce-api` filters by enabled sources) |
| `INGEST_SELF` | No | `false` | Set `true` if you also want messages sent by the linked phone itself to be ingested |

## Deploy on Railway

1. Create a new service in the Railway project pointing to `services/whatsapp-group-listener`.
2. Attach a persistent **Volume** mounted at `/app/auth_info` so you do not need to re-scan the QR code on every deploy.
3. Set `COMMERCE_API_URL`, `WHATSAPP_INGEST_SECRET`, and `AUTH_DIR=/app/auth_info`.
4. Open `https://<your-worker-domain>/qr` in a browser and scan the QR code with WhatsApp (**Linked Devices -> Link a Device**).
5. Open `https://<your-worker-domain>/groups` to view the Group JIDs (e.g. `120363...@g.us`).
6. Copy the Group JID into **Admin -> WhatsApp ingestion** (`/admin/whatsapp-ingestion`) on `sarees.nistta.com` and map it to the target vendor.
