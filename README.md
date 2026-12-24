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

## Quick start

### Option A — Deploy your own server

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsa-ma%2Fmonzo-personal-mcp&project-name=monzo-personal-mcp&repository-name=monzo-personal-mcp)

1. Deploy using the button and open **Visit** on your new Vercel project. The server's homepage guides you through Monzo client registration, production secrets, and connecting your AI assistant.
2. In the [Monzo Developer Portal](https://developers.monzo.com/), approve the mobile app access request and create a confidential OAuth client. Copy the exact callback from your setup page. Open the registered client to find its client ID, client secret, and owner ID. If the Clients list is empty after submitting, check mobile approval and reload before retrying to avoid duplicate registrations.
3. Add the following four variables as **production secrets** in your own Vercel project. Use the setup page's browser-only generator for the encryption key.

   | Variable | Value |
   | --- | --- |
   | `MONZO_CLIENT_ID` | Monzo OAuth client ID |
   | `MONZO_CLIENT_SECRET` | Monzo OAuth client secret |
   | `MONZO_USER_ID` | The OAuth client owner ID (starts with `user_`) |
   | `TOKEN_KEY` | Random 32-byte base64url encryption key |

4. Redeploy the project after saving the secrets and reload its homepage to see the configuration status. Vercel supplies the production domain, so `PUBLIC_URL` is optional; set it only to override the detected origin with the exact HTTPS production URL.
5. Add the MCP URL shown on the setup page to [ChatGPT as a custom MCP server](https://developers.openai.com/plugins/deploy/connect-chatgpt). Choose OAuth with Client ID Metadata Document (CIMD). Open the newest Monzo email link for this connection, approve access in the mobile app and return to ChatGPT. Try asking for your balance. Availability depends on your ChatGPT account and workspace.

### Option B — Ask your coding agent to set it up

```sh
npx skills add sa-ma/monzo-personal-mcp --skill monzo-personal-mcp-setup -g
```

Then ask your agent: **“Set up Monzo Personal MCP for me.”** The setup skill guides the agent through creating or reusing your project, registering the Monzo OAuth client, configuring credentials securely, verifying the deployment and connecting ChatGPT. You still complete the Monzo login and consent steps yourself.

### Manual configuration and other MCP clients

The deployment uses Node.js 24. You can generate `TOKEN_KEY` locally with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Never share secrets in prompts, logs or source control. The default ChatGPT client metadata identifier and stable callback require no additional MCP secret. Other clients can use an explicitly configured static `MCP_CLIENT_ID`, `MCP_CLIENT_SECRET`, and `MCP_REDIRECT_URI`. Use S256 PKCE and `monzo:read` scope. See `.env.example` and the [ChatGPT authentication documentation](https://developers.openai.com/plugins/build/auth).

Verify the deployment without retrieving financial data:

```sh
node skills/monzo-personal-mcp-setup/scripts/check.mjs https://YOUR-VERCEL-DOMAIN
```

Reconnect when the token expires or when requesting historical transactions older than 90 days. Live financial access still requires Monzo sign-in and approval. The server's API allowlist enforces read-only access even though Monzo's consent page can list additional upstream capabilities.

The OAuth bridge supports one explicitly configured MCP client and one Monzo user; it defaults to ChatGPT’s stable CIMD public client and optionally supports a confidential static client. Dynamic client registration, refresh grants, and automatic refresh storage are excluded. The upstream authorization code stays encrypted until the PKCE-bound token exchange and is consumed by Monzo on exchange. Access credentials are authenticated-encrypted, scoped to this deployment and client, and expire no later than the Monzo token. Rotating `TOKEN_KEY` invalidates previously issued credentials. Protect your production deployment and avoid enabling request-body, token or MCP result capture in Vercel observability. You can apply optional rate limits in Vercel Firewall.

## Development

```sh
npm ci
npm test
```

Tests use mocked Monzo responses; they never access your account. Vercel deployment and real OAuth linking require your own credentials. Do not commit a populated `.env`.
