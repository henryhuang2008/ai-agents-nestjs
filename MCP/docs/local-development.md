# Local development

## Prerequisites

- Node.js 22.12 or later and npm.
- Internet access to the public API providers for live tool calls.
- A DeepSeek API key for the chat agent. The standalone MCP server works without a DeepSeek key.

## Install and start

From the project directory, run the following in PowerShell.

```powershell
npm ci
Copy-Item .env.example .env
npm run build
npm start
```

Open `.env` and set `DEEPSEEK_API_KEY` when you are ready to test the chat agent. The default model is `deepseek-v4-pro`, which is documented by [DeepSeek's tool-calling guide](https://api-docs.deepseek.com/guides/tool_calls). Set `DEEPSEEK_MODEL` to another supported tool-capable model if appropriate for your account.

The application binds to `127.0.0.1:3000` by default.

| Endpoint | Purpose |
| --- | --- |
| `http://127.0.0.1:3000/mcp` | MCP Streamable HTTP with SSE |
| `http://127.0.0.1:3000/chat` | JSON chat endpoint |
| `http://127.0.0.1:3000/docs` | Swagger UI |

To change the local port, update `PORT` and `MCP_SERVER_URL` together. `MCP_SERVER_URL` can be omitted to derive it from `HOST` and `PORT`.

## Test MCP directly

Start the application and then launch MCP Inspector from a separate terminal. The latest Inspector requires Node.js 22.23.4 or a supported newer runtime. Inspector 1.0.0 was used for CLI verification on the workspace's Node.js 22.20.0.

```powershell
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP**, enter `http://127.0.0.1:3000/mcp`, and connect. List the tools and execute them with the inputs below.

| Tool | Example arguments |
| --- | --- |
| `get_country` | `{"name":"Japan"}` |
| `get_public_holidays` | `{"countryCode":"JP","year":2027}` |

An MCP response may use `text/event-stream` (SSE). The Inspector handles the JSON-RPC protocol and displays the tool results.

For CLI verification on the existing Node.js 22.20.0 runtime, the following commands were tested successfully.

```powershell
npx --yes @modelcontextprotocol/inspector@1.0.0 --cli http://127.0.0.1:3000/mcp --transport http --method tools/list
npx --yes @modelcontextprotocol/inspector@1.0.0 --cli http://127.0.0.1:3000/mcp --transport http --method tools/call --tool-name get_country --tool-arg name=Japan
npx --yes @modelcontextprotocol/inspector@1.0.0 --cli http://127.0.0.1:3000/mcp --transport http --method tools/call --tool-name get_public_holidays --tool-arg countryCode=JP --tool-arg year=2027
```

The `get_country` integration uses [API Countries](https://countries.dev/) because the legacy REST Countries endpoint was retired. The `get_public_holidays` integration uses [Nager.Date](https://date.nager.at/).

## Test the chat agent

With a configured DeepSeek key, send a question through Swagger or PowerShell.

```powershell
$body = @{ message = 'What is the capital of Japan and what public holidays does it have in 2027?' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3000/chat' -ContentType 'application/json' -Body $body
```

The response contains an `answer` and the `sources` collected from successful tool results. Try a country-only question, a public holiday question, and the combined example to verify tool selection and chaining.

## Verification commands

```powershell
npm run test -- src/common/http-client/http-client.service.spec.ts
npm run test
npm run build
npm run lint
npm run test:e2e
```

The automated tests use mocked providers and credentials-free MCP requests. The application uses no database for the MVP.

## Troubleshooting

- A 503 from `/chat` can indicate a missing DeepSeek key, an unavailable model or an MCP connection failure. Check the local environment settings and service logs.
- If MCP Inspector cannot connect, confirm that the application is listening and the transport is Streamable HTTP at `/mcp`.
- Provider errors can indicate unsupported data, an upstream rate limit, malformed responses or a timeout. The tools expose readable errors.
- The HTTP client uses `HTTP_TIMEOUT_MS` (10 seconds by default) for public API requests.
