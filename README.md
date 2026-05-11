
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

- SQLite storage
- AES-256-GCM encryption
- AWS SDK compatible JSON endpoint
- Web UI dashboard
- Create/update/delete secrets
- Secret version history with `AWSCURRENT` and `AWSPREVIOUS`
- AWS-style ARN and timestamp responses
- Search secrets
- Vanilla JS frontend

## Prerequisites

- Node.js 20 or newer
- npm
- A free local port, default `6000`

## Setup and Configuration

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables


Current PowerShell session:

```powershell
$env:PORT = "6000"
$env:LOCAL_SECRETS_KEY = "change-this-local-key"
$env:AWS_REGION = "us-east-1"
$env:AWS_ACCOUNT_ID = "000000000000"
```

Environment variables:

- `PORT` default `6000`
- `LOCAL_SECRETS_KEY` default `local-super-secret-key`
- `AWS_REGION` default `us-east-1`
- `AWS_ACCOUNT_ID` default `000000000000`

### 3. Start the server

```bash
npm start
```

On startup, the app automatically:

- creates `secrets.db` if it does not exist
- creates the `secrets` and `secret_versions` tables if needed
- backfills version metadata for older records created before versioning was added

### 4. Open the local endpoints

- UI: `http://localhost:6000`
- AWS SDK endpoint: `http://localhost:6000/aws`

The server also accepts AWS JSON requests on `POST /`, which is useful for SDK clients configured with the base endpoint `http://localhost:6000`.

### 5. Configure an AWS SDK client

Example with the AWS SDK for JavaScript v3:

```js
const {
  SecretsManagerClient,
  GetSecretValueCommand
} = require("@aws-sdk/client-secrets-manager");

const client = new SecretsManagerClient({
  region: "us-east-1",
  endpoint: "http://localhost:6000/aws",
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

### 6. Run the built-in smoke test

```bash
npm run smoke:aws
```

Optional environment variables for the sample client:

- `SECRETS_MANAGER_ENDPOINT`
- `SECRET_ID`

### 7. Create a secret manually from the UI

1. Open `http://localhost:6000`
2. Enter a secret name such as `db/password`
3. Enter the secret value
4. Click create
5. Use the SDK client or the smoke test to read it back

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

- Stop the server with `Ctrl+C`
- Delete `secrets.db` if you want a clean local reset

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
