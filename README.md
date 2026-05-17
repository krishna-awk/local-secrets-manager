
# Local AWS Secrets Manager Clone

A self-hosted local secrets manager inspired by AWS Secrets Manager.

The current Node.js stack is fine for a lightweight local clone with a custom UI. If you need strict AWS parity across IAM, SigV4 enforcement, rotation workflows, and the broader Secrets Manager surface, use LocalStack instead of a custom clone.

## AWS Format Compatibility

For the operations implemented in this project, the wire format follows the same JSON protocol shape used by AWS Secrets Manager:

- `POST` request
- `Content-Type: application/x-amz-json-1.1`
- `X-Amz-Target: secretsmanager.<Operation>` header
- JSON request bodies such as `Name`, `SecretId`, `SecretString`, `SecretBinary`, and `ClientRequestToken`
- AWS-style JSON response fields such as `ARN`, `Name`, `VersionId`, `VersionStages`, `CreatedDate`, `SecretList`, and `VersionIdsToStages`

It is not an exact AWS replacement. The main differences are:

- No IAM or SigV4 validation
- No KMS integration
- No multi-region replication
- No rotation workflow or Lambda integration
- Only the operations listed in this README are implemented
- Storage is local SQLite instead of the AWS-managed backend

## Features

- SQLite storage via `sql.js` (pure JavaScript, no native build tools)
- AES-256-GCM encryption
- AWS SDK compatible JSON endpoint on both `/aws` and `/`
- Web UI dashboard with REST API endpoints for secret management
- Create/update/delete secrets
- Secret version history with `AWSCURRENT` and `AWSPREVIOUS`
- AWS-style ARN and timestamp responses
- Search secrets
- Vanilla JS frontend
- User logon auto-start via Task Scheduler

## Prerequisites

- Node.js
- npm
- A free local port, default `6001`

**Node.js Version Note:** `better-sqlite3` was removed because it needs native compilation and Visual C++ Build Tools on Windows. The project now uses `sql.js`, so it runs without native build steps and works with newer Node.js versions, including Node 26.

Current known-good setup on this machine:

- System Node: `v26.1.0`
- nvm Node: `v24.15.0`
- npm: `11.13.0`

The main app runs correctly on Node 26. The server now uses `sql.js` and no longer requires native SQLite bindings. Note: the existing detached launcher script still hardcodes a local Node 24 path on this machine and may need adjustment if you want hidden startup behavior.

## Setup and Configuration

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables


Current PowerShell session:

```powershell
$env:PORT = "6001"
$env:LOCAL_SECRETS_KEY = "change-this-local-key"
$env:AWS_REGION = "us-east-1"
$env:AWS_ACCOUNT_ID = "000000000000"
```

Environment variables:

- `PORT` default `6001`
- `LOCAL_SECRETS_KEY` default `local-super-secret-key`
- `AWS_REGION` default `us-east-1`
- `AWS_ACCOUNT_ID` default `000000000000`

### 3. Start the server

```bash
npm start
```

On startup, the app automatically:

- creates the database folder `../Database` if it does not exist
- creates `../Database/secrets.db` if it does not exist
- creates the `secrets` and `secret_versions` tables if needed
- backfills version metadata for older records created before versioning was added

## What Changed To Fix Windows Setup

The original Windows issue was `better-sqlite3` failing to install without Visual C++ Build Tools. The following changes were made:

1. Removed `better-sqlite3`.
2. Switched storage to `sql.js`, which is pure JavaScript/WebAssembly and does not need native compilation.
3. Kept SQLite as the storage format, so data is still stored in a `.db` file rather than JSON.
4. Moved the database out of the repo folder to `../Database/secrets.db`.
5. Kept AES-256-GCM encryption for secret values.
6. Updated the detached launcher so the app starts hidden and keeps running after the launching window closes.
7. Tried Task Scheduler, but domain policy blocked task creation for the current user.
8. Added user logon auto-start through Task Scheduler only.

This means you do **not** need to remove Node 26 and you do **not** need Visual C++ Build Tools for this project anymore.

### 4. Open the local endpoints

- UI: `http://localhost:6001`
- AWS SDK endpoint: `http://localhost:6001/aws`

The server also accepts AWS JSON requests on `POST /`, which is useful for SDK clients configured with the base endpoint `http://localhost:6001`.

### 5. Configure an AWS SDK client

Example with the AWS SDK for JavaScript v3:

```js
const {
  SecretsManagerClient,
  GetSecretValueCommand
} = require("@aws-sdk/client-secrets-manager");

const client = new SecretsManagerClient({
  region: "us-east-1",
  endpoint: "http://localhost:6001/aws",
  credentials: {
    accessKeyId: "local",
    secretAccessKey: "local"
  }
});

async function run() {
  const result = await client.send(
    new GetSecretValueCommand({
      SecretId: "db/password"
    })
  );

  console.log(result.SecretString);
}

run();
```

### 5.1 Calling code without app changes

If your current code already uses `SecretsManagerClient`, you do not need application code changes. Point the client to the local endpoint by environment or config.

If you want explicit local-plus-AWS switching in code, use this pattern:

```js
const { SecretsManagerClient, GetSecretValueCommand } = require("@aws-sdk/client-secrets-manager");

function buildSecretsClient(region) {
  const useLocal = process.env.USE_LOCAL_SECRETS === "true";

  if (!useLocal) {
    return new SecretsManagerClient({ region });
  }

  return new SecretsManagerClient({
    region,
    endpoint: process.env.LOCAL_SECRETS_ENDPOINT || "http://localhost:6001/aws",
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "local",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "local"
    }
  });
}

async function getAWSSecret(secretName, region) {
  const client = buildSecretsClient(region);
  const command = new GetSecretValueCommand({ SecretId: secretName });
  const data = await client.send(command);
  return JSON.parse(data.SecretString || Buffer.from(data.SecretBinary).toString("ascii"));
}
```

Recommended environment variables in local mode:

- `USE_LOCAL_SECRETS=true`
- `LOCAL_SECRETS_ENDPOINT=http://localhost:6001/aws`
- `AWS_REGION=us-east-1`
- `AWS_ACCESS_KEY_ID=local`
- `AWS_SECRET_ACCESS_KEY=local`

### 5.2 Use this from any other app (command mode)

If you want another Node.js app to use this local server without code changes, set these environment variables before starting that app.

PowerShell example:

```powershell
$env:USE_LOCAL_SECRETS = "true"
$env:LOCAL_SECRETS_ENDPOINT = "http://localhost:6001/aws"
$env:AWS_REGION = "us-east-1"
$env:AWS_ACCESS_KEY_ID = "local"
$env:AWS_SECRET_ACCESS_KEY = "local"

node .\server.js
```

This points AWS SDK calls to localhost and uses placeholder credentials (no real AWS keys needed).

### 5.3 Use this from any other app (manual code mode)

If you prefer to hardcode local behavior in your app code, use this client builder. It automatically uses localhost when `USE_LOCAL_SECRETS=true`.

```js
const { SecretsManagerClient } = require("@aws-sdk/client-secrets-manager");

function createSecretsClient(region = process.env.AWS_REGION || "us-east-1") {
  const useLocal = process.env.USE_LOCAL_SECRETS === "true";

  if (!useLocal) {
    return new SecretsManagerClient({ region });
  }

  return new SecretsManagerClient({
    region,
    endpoint: process.env.LOCAL_SECRETS_ENDPOINT || "http://localhost:6001/aws",
    credentials: {
      accessKeyId: "local",
      secretAccessKey: "local"
    }
  });
}
```

Important notes:

- Use `http://localhost:6001/aws` as the endpoint for AWS SDK clients.
- AWS SDK still requires a credentials object, but values can be dummy (`local` / `local`).
- No AWS IAM user, access key, or secret key is required for local mode.

### 6. Run the built-in smoke test

```bash
npm run smoke:aws
```

Optional environment variables for the sample client:

- `SECRETS_MANAGER_ENDPOINT`
- `SECRET_ID`

### 7. Create a secret manually from the UI

1. Open `http://localhost:6001`
2. Enter a secret name such as `db/password`
3. Enter the secret value
4. Click create
5. Use the SDK client or the smoke test to read it back

### 10. Run continuously on Windows

Use a single manual Task Scheduler entry with the detached launcher.

- Program/script: `powershell.exe`
- Arguments: `-WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File "<path-to-repo>\scripts\run-server-detached.ps1"`
- Trigger: `At log on`
- Run only when user is logged on

If you prefer a command-line form, use:

```powershell
schtasks /Create /TN "LocalSecretsManager" /TR 'powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File "<path-to-repo>\scripts\run-server-detached.ps1"' /SC ONLOGON /RL LIMITED /F
```

This is the only scheduler configuration required for this app. Do not add unrelated DynamoDB or other task entries here.

#### Manual start now

```powershell
.\scripts\run-server-detached.ps1
```

#### Can I restart and see it?

Yes. After you sign out and sign back in, or reboot Windows, the scheduled task should launch the app automatically for your user account.

After restart/logon, verify it with either of these:

- Open `http://localhost:6001`
- Run `netstat -ano | findstr ":6001"`

#### Manual start now

```powershell
.\scripts\run-server-detached.ps1
```



Server logs are written to:

- `logs/server.log`

### 8. Call the AWS-compatible HTTP API directly

Example `GetSecretValue` request:

```http
POST /aws HTTP/1.1
Content-Type: application/x-amz-json-1.1
X-Amz-Target: secretsmanager.GetSecretValue

{
  "SecretId": "db/password"
}
```

Example `CreateSecret` request:

```http
POST /aws HTTP/1.1
Content-Type: application/x-amz-json-1.1
X-Amz-Target: secretsmanager.CreateSecret

{
  "Name": "db/password",
  "SecretString": "supersecret"
}
```

### 9. Stop or reset the local instance

- If started in a visible terminal, stop the server with `Ctrl+C`
- If started with `run-server-detached.ps1`, stop it with PowerShell:

```powershell
Get-Process node | Stop-Process -Force
```

- Delete `../Database/secrets.db` if you want a clean local reset

## Database Schema

```sql
CREATE TABLE secrets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE secret_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  secret_id INTEGER NOT NULL,
  version_id TEXT NOT NULL,
  secret_value TEXT NOT NULL,
  is_binary INTEGER NOT NULL DEFAULT 0,
  version_stages TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(secret_id, version_id)
);
```

## AWS SDK Compatible Operations

- `CreateSecret`
- `DeleteSecret`
- `DescribeSecret`
- `GetSecretValue`
- `ListSecrets`
- `PutSecretValue`
- `RestoreSecret`
- `UpdateSecret`

### GetSecretValue

Header:

```text
X-Amz-Target: secretsmanager.GetSecretValue
```

Request:

```json
{
  "SecretId": "db/password"
}
```

Response example:

```json
{
  "ARN": "arn:aws:secretsmanager:us-east-1:000000000000:secret:db/password",
  "Name": "db/password",
  "VersionId": "8d7c5c7c-5cf7-4ce6-8b83-b616a511ab08",
  "VersionStages": ["AWSCURRENT"],
  "CreatedDate": 1778467600.737,
  "SecretString": "supersecret"
}
```

### ListSecrets

Header:

```text
X-Amz-Target: secretsmanager.ListSecrets
```

Request:

```json
{}
```

Response example:

```json
{
  "SecretList": [
    {
      "ARN": "arn:aws:secretsmanager:us-east-1:000000000000:secret:db/password",
      "Name": "db/password",
      "CreatedDate": 1778467600.737,
      "LastChangedDate": 1778467600.737,
      "SecretVersionsToStages": {
        "8d7c5c7c-5cf7-4ce6-8b83-b616a511ab08": ["AWSCURRENT"]
      }
    }
  ]
}
```

## Verification

The bundled smoke test uses the AWS SDK for JavaScript v3 and verifies the request/response format against the local server:

```bash
npm run smoke:aws
```

## Recommended Future Improvements

- SigV4 request verification
- IAM-style access control
- Secret rotation
- Audit logs
- Docker support
- PostgreSQL support
- Multi-user support
