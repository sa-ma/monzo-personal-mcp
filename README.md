# Monzo Personal MCP

**Unofficial, independent MCP server for personal use with your own Monzo account.** This project is not affiliated with, endorsed by, or maintained by Monzo. It uses the [Monzo Developer API](https://docs.monzo.com/), which is intended for personal and small explicitly authorised integrations. It is not a public banking service or an Open Banking provider. Self-host your own instance.

A stateless, read-only remote MCP server using Vercel Functions and `mcp-handler`. It retrieves live financial data and does not persist financial records, access tokens, refresh tokens, or MCP sessions. The MCP client holds an encrypted short-lived credential. Vercel holds only static configuration and encryption secrets. The connected AI provider can retain data returned to its client under its own policies.

## Tools

- `list_accounts` — account discovery
- `get_balance` — available and total balance
- `list_pots` — savings pots
- `list_transactions` — paginated date range, with merchant details
- `get_transaction` — individual transaction

All Monzo financial requests use a fixed GET allowlist. Amounts are in minor currency units. Query start is inclusive and end exclusive, using RFC3339 timestamps. Older-than-90-day queries request renewed authentication when the existing credential was issued at least four minutes ago. Monzo grants full history briefly after approval; if a query is denied or interrupted, reconnect and retry immediately. Automatic reconnection depends on the MCP client. No historical data is cached.

## Setup

1. Create your own Monzo Developer OAuth client at [developers.monzo.com](https://developers.monzo.com/). Its callback is `https://YOUR-VERCEL-DOMAIN/oauth/monzo/callback`.
2. Obtain your own Monzo user ID from the portal's authenticated `/ping/whoami` response (it starts with `user_`). The server accepts tokens for only this configured user ID.
3. Import this repository into [Vercel](https://vercel.com/new). Set the Node.js runtime to 24 and configure the environment values from `.env.example` as secrets where applicable. `PUBLIC_URL` must be the exact production HTTPS origin without a trailing slash. Production callback and client redirect URLs must exactly match their registrations.
4. Generate a random `TOKEN_KEY`, for example with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. For ChatGPT, use the default client metadata identifier and stable redirect URI shown in `.env.example`; the client uses PKCE without a shared secret. Do not share any secrets in prompts, logs or source control.
5. Configure a custom MCP connection in a compatible client with URL `https://YOUR-VERCEL-DOMAIN/api/mcp`, OAuth, and select Client ID Metadata Document (CIMD) for ChatGPT. The server supports ChatGPT’s preconfigured HTTPS client identifier and stable callback, as advertised in discovery. Other clients can use an explicitly configured static `MCP_CLIENT_ID`, `MCP_CLIENT_SECRET`, and `MCP_REDIRECT_URI`. Use S256 PKCE and the `monzo:read` scope. Deploy again after setting environment values. See [ChatGPT connection setup](https://developers.openai.com/plugins/deploy/connect-chatgpt) and [authentication documentation](https://developers.openai.com/plugins/build/auth). Eligibility depends on your account and workspace.
6. Connect, sign in to Monzo, approve access in the Monzo app, and follow the continue link. Try listing accounts and reading a balance. Reconnect when the token expires. Repeat approval before requesting extended history. Client compatibility and live Monzo authentication must be verified before relying on this integration.

The OAuth bridge supports one explicitly configured MCP client and one Monzo user; it defaults to ChatGPT’s stable CIMD public client and optionally supports a confidential static client. Dynamic client registration, refresh grants, and automatic refresh storage are excluded. The upstream authorization code stays encrypted until the PKCE-bound token exchange and is consumed by Monzo on exchange. Access credentials are authenticated-encrypted, scoped to this deployment and client, and expire no later than the Monzo token. Rotating `TOKEN_KEY` invalidates previously issued credentials. Protect your production deployment and avoid enabling request-body, token or MCP result capture in Vercel observability. You can apply optional rate limits in Vercel Firewall.

## Development

```sh
npm ci
npm test
```

Tests use mocked Monzo responses; they never access your account. Vercel deployment and real OAuth linking require your own credentials. Do not commit a populated `.env`.
