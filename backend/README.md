# Twiggy Genie Backend & MCP Server

## Running the M3 MCP Server

The MCP server exposes Twiggy Genie's profile, search, menu, cart, and order tools with typed Pydantic input/output schemas, per-user JWT authentication, and strict `preview_order` -> `place_order` confirmation enforcement.

### 1. `stdio` (Claude Desktop / Cursor / MCP Inspector)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "D:\\Projects\\Twiggy-Genie\\backend\\.venv\\Scripts\\python.exe",
      "args": ["-m", "app.mcp_server"],
      "cwd": "D:\\Projects\\Twiggy-Genie\\backend",
      "env": {
        "TWIGGY_AUTH_TOKEN": "<your-jwt-access-token>"
      }
    }
  }
}
```

Alternatively, omit `TWIGGY_AUTH_TOKEN` and call the `login(email, password)` MCP tool at the start of the session, or set `TWIGGY_USER_EMAIL` + `TWIGGY_USER_PASSWORD`.

### 2. Streamable HTTP (MCP Inspector / Remote Clients)

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.mcp_server --transport streamable-http --host 127.0.0.1 --port 8001
```

Pass `Authorization: Bearer <your-jwt-access-token>` in the client request headers.

### 3. MCP Inspector

```powershell
npx @modelcontextprotocol/inspector D:\Projects\Twiggy-Genie\backend\.venv\Scripts\python.exe -m app.mcp_server
```
