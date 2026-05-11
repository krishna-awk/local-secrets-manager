
# Architecture Overview

## Components

### Backend
- Express.js API server
- SQLite database
- AES-256-GCM encryption layer
- Automatic schema migration for local startup

### Frontend
- Vanilla HTML/CSS/JS dashboard
- Fetch API for async operations

### AWS Compatibility Layer
- JSON RPC style endpoint
- Uses X-Amz-Target header
- Accepts `application/x-amz-json-1.1`
- Exposes `POST /aws` and `POST /`
- Compatible with AWS SDK Secrets Manager client for the supported operations
- Returns AWS-style ARN, version, and timestamp fields

Supported operations:

- `CreateSecret`
- `DeleteSecret`
- `DescribeSecret`
- `GetSecretValue`
- `ListSecrets`
- `PutSecretValue`
- `RestoreSecret`
- `UpdateSecret`

Compatibility boundaries:

- No IAM or SigV4 request validation
- No KMS integration
- No rotation Lambda workflow
- Local SQLite persistence instead of AWS-managed storage

## Security Model

Secrets are encrypted before storage using:
- AES-256-GCM
- Random IV
- Authentication tag

Encrypted payload structure:

```json
{
  "iv": "...",
  "tag": "...",
  "data": "..."
}
```

## Storage

SQLite database:
- Lightweight
- Local-first
- No external dependencies
- Stores the current secret record plus version history metadata

## Deployment

Runs locally on:
- Windows
- Linux
- macOS

Requires:
- Node.js

Runtime configuration:

- `PORT`
- `LOCAL_SECRETS_KEY`
- `AWS_REGION`
- `AWS_ACCOUNT_ID`
