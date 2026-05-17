
const express = require("express");
const SqlDatabase = require("./sqldb");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 6001);
const AWS_REGION = process.env.AWS_REGION || "us-east-1";
const AWS_ACCOUNT_ID = process.env.AWS_ACCOUNT_ID || "000000000000";

const DB_DIR = path.join(__dirname, "..", "Database");
const DB_PATH = path.join(DB_DIR, "secrets.db");
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const db = new SqlDatabase(DB_PATH);

app.use(
  express.json({
    type: ["application/json", "application/x-amz-json-1.1", "application/x-amz-json-1.0"]
  })
);
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

const ENCRYPTION_KEY = crypto
  .createHash("sha256")
  .update(process.env.LOCAL_SECRETS_KEY || "local-super-secret-key")
  .digest();

class AwsError extends Error {
  constructor(type, message, statusCode = 400) {
    super(message);
    this.name = "AwsError";
    this.type = type;
    this.statusCode = statusCode;
  }
}

const statements = {
  getSecretById: db.prepare("SELECT * FROM secrets WHERE id = ?"),
  getSecretByName: db.prepare("SELECT * FROM secrets WHERE name = ?"),
  listSecrets: db.prepare("SELECT * FROM secrets ORDER BY name ASC"),
  listActiveSecrets: db.prepare("SELECT * FROM secrets WHERE deleted_at IS NULL ORDER BY updated_at DESC"),
  insertSecret: db.prepare(`
    INSERT INTO secrets(name, value, description, created_at, updated_at, deleted_at)
    VALUES (?, ?, ?, ?, ?, NULL)
  `),
  updateSecretCurrent: db.prepare(`
    UPDATE secrets
    SET value = ?, description = ?, updated_at = ?
    WHERE id = ?
  `),
  updateSecretDescription: db.prepare(`
    UPDATE secrets
    SET description = ?, updated_at = ?
    WHERE id = ?
  `),
  markSecretDeleted: db.prepare(`
    UPDATE secrets
    SET deleted_at = ?, updated_at = ?
    WHERE id = ?
  `),
  restoreSecret: db.prepare(`
    UPDATE secrets
    SET deleted_at = NULL, updated_at = ?
    WHERE id = ?
  `),
  deleteSecret: db.prepare("DELETE FROM secrets WHERE id = ?"),
  insertVersion: db.prepare(`
    INSERT INTO secret_versions(secret_id, version_id, secret_value, is_binary, version_stages, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `),
  getVersions: db.prepare(`
    SELECT *
    FROM secret_versions
    WHERE secret_id = ?
    ORDER BY created_at DESC, id DESC
  `),
  getVersionById: db.prepare(`
    SELECT *
    FROM secret_versions
    WHERE secret_id = ? AND version_id = ?
  `),
  updateVersionStages: db.prepare(`
    UPDATE secret_versions
    SET version_stages = ?
    WHERE id = ?
  `)
};

function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);

  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");

  const tag = cipher.getAuthTag();

  return JSON.stringify({
    iv: iv.toString("hex"),
    tag: tag.toString("hex"),
    data: encrypted
  });
}

function decrypt(payload) {
  const parsed = JSON.parse(payload);

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    ENCRYPTION_KEY,
    Buffer.from(parsed.iv, "hex")
  );

  decipher.setAuthTag(Buffer.from(parsed.tag, "hex"));

  let decrypted = decipher.update(parsed.data, "hex", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}

function nowIso() {
  return new Date().toISOString();
}

function toAwsTimestamp(value) {
  return value ? Date.parse(value) / 1000 : undefined;
}

function buildArn(name) {
  return `arn:aws:secretsmanager:${AWS_REGION}:${AWS_ACCOUNT_ID}:secret:${name}`;
}

function parseVersionStages(versionStages) {
  try {
    const parsed = JSON.parse(versionStages);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function serializeVersionStages(stages) {
  return JSON.stringify([...new Set(stages)]);
}

function createAwsError(type, message, statusCode = 400) {
  return new AwsError(type, message, statusCode);
}

function sendAwsError(res, error) {
  const type = error instanceof AwsError ? error.type : "InternalServiceError";
  const statusCode = error instanceof AwsError ? error.statusCode : 500;
  const message = error instanceof Error ? error.message : "Unknown error";

  if (!(error instanceof AwsError)) {
    console.error(error);
  }

  return res
    .status(statusCode)
    .type("application/x-amz-json-1.1")
    .set("x-amzn-RequestId", crypto.randomUUID())
    .set("x-amzn-errortype", type)
    .json({
      __type: type,
      Message: message
    });
}

function sendAwsJson(res, payload) {
  return res
    .type("application/x-amz-json-1.1")
    .set("x-amzn-RequestId", crypto.randomUUID())
    .json(payload);
}

function sendApiError(res, error) {
  if (error instanceof AwsError) {
    const statusCode = error.type === "ResourceNotFoundException" ? 404 : error.statusCode;

    return res.status(statusCode).json({
      success: false,
      error: error.message,
      code: error.type
    });
  }

  console.error(error);

  return res.status(500).json({
    success: false,
    error: error.message
  });
}

function requireNonEmptyString(value, fieldName) {
  if (typeof value !== "string" || !value.trim()) {
    throw createAwsError("ValidationException", `${fieldName} must be a non-empty string.`);
  }

  return value.trim();
}

function normalizeUiSecretValue(value) {
  if (value === undefined || value === null) {
    throw createAwsError("ValidationException", "value is required.");
  }

  if (typeof value === "object") {
    if (Array.isArray(value)) {
      throw createAwsError("ValidationException", "value must be a JSON object, not an array.");
    }

    try {
      return JSON.stringify(value);
    } catch {
      throw createAwsError("ValidationException", "value must be valid JSON data.");
    }
  }

  if (typeof value !== "string") {
    throw createAwsError("ValidationException", "value must be a string or JSON object.");
  }

  const trimmed = value.trim();

  if (!trimmed) {
    throw createAwsError("ValidationException", "value must be a non-empty string.");
  }

  try {
    const parsed = JSON.parse(trimmed);

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw createAwsError("ValidationException", "value must be a JSON object.");
    }

    return JSON.stringify(parsed);
  } catch (error) {
    if (error instanceof AwsError) {
      throw error;
    }

    throw createAwsError("ValidationException", "value must be a valid JSON object.");
  }
}

function decodeNextToken(nextToken) {
  if (!nextToken) {
    return 0;
  }

  try {
    const offset = Number(Buffer.from(nextToken, "base64").toString("utf8"));

    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error("Invalid token");
    }

    return offset;
  } catch {
    throw createAwsError("InvalidNextTokenException", "Invalid NextToken provided.");
  }
}

function encodeNextToken(offset) {
  return Buffer.from(String(offset), "utf8").toString("base64");
}

function parseSecretIdentifier(secretId) {
  const parsedId = requireNonEmptyString(secretId, "SecretId");

  if (parsedId.startsWith("arn:aws:secretsmanager:")) {
    const marker = ":secret:";
    const markerIndex = parsedId.indexOf(marker);

    if (markerIndex >= 0) {
      return parsedId.slice(markerIndex + marker.length);
    }
  }

  return parsedId;
}

function getSecretByIdentifier(secretId, options = {}) {
  const identifier = parseSecretIdentifier(secretId);
  let secret = statements.getSecretByName.get(identifier);

  if (!secret && /^[0-9]+$/.test(identifier)) {
    secret = statements.getSecretById.get(Number(identifier));
  }

  if (!secret) {
    throw createAwsError(
      "ResourceNotFoundException",
      "Secrets Manager can't find the specified secret."
    );
  }

  if (!options.allowDeleted && secret.deleted_at) {
    throw createAwsError(
      "InvalidRequestException",
      "The secret is scheduled for deletion and cannot be used."
    );
  }

  return secret;
}

function getSecretByUiId(secretId) {
  const numericId = Number(secretId);

  if (!Number.isInteger(numericId) || numericId <= 0) {
    throw createAwsError("ValidationException", "Secret id must be a positive integer.");
  }

  const secret = statements.getSecretById.get(numericId);

  if (!secret) {
    throw createAwsError("ResourceNotFoundException", "Secret not found.");
  }

  return secret;
}

function getSecretVersions(secretId) {
  return statements.getVersions.all(secretId).map((version) => ({
    ...version,
    is_binary: Boolean(version.is_binary),
    version_stages: parseVersionStages(version.version_stages)
  }));
}

function getVersionStagesMap(secretId) {
  return getSecretVersions(secretId).reduce((result, version) => {
    result[version.version_id] = version.version_stages;
    return result;
  }, {});
}

function findSecretVersion(secretId, options = {}) {
  const versions = getSecretVersions(secretId);

  if (!versions.length) {
    throw createAwsError(
      "ResourceNotFoundException",
      "Secrets Manager can't find the specified secret version."
    );
  }

  const versionById = options.versionId
    ? versions.find((version) => version.version_id === options.versionId)
    : null;
  const versionByStage = options.versionStage
    ? versions.find((version) => version.version_stages.includes(options.versionStage))
    : null;

  if (options.versionId && !versionById) {
    throw createAwsError(
      "ResourceNotFoundException",
      "Secrets Manager can't find the specified secret version."
    );
  }

  if (options.versionStage && !versionByStage) {
    throw createAwsError(
      "ResourceNotFoundException",
      "Secrets Manager can't find the specified secret stage."
    );
  }

  if (versionById && versionByStage && versionById.id !== versionByStage.id) {
    throw createAwsError(
      "InvalidParameterException",
      "VersionId and VersionStage must refer to the same secret version."
    );
  }

  return (
    versionById ||
    versionByStage ||
    versions.find((version) => version.version_stages.includes("AWSCURRENT")) ||
    versions[0]
  );
}

function pickSecretPayload(payload) {
  const hasSecretString = Object.prototype.hasOwnProperty.call(payload, "SecretString");
  const hasSecretBinary = Object.prototype.hasOwnProperty.call(payload, "SecretBinary");

  if (hasSecretString === hasSecretBinary) {
    throw createAwsError(
      "ValidationException",
      "Exactly one of SecretString or SecretBinary must be supplied."
    );
  }

  if (hasSecretString) {
    if (typeof payload.SecretString !== "string") {
      throw createAwsError("ValidationException", "SecretString must be a string.");
    }

    return {
      rawValue: payload.SecretString,
      isBinary: false
    };
  }

  if (typeof payload.SecretBinary !== "string") {
    throw createAwsError("ValidationException", "SecretBinary must be a base64 string.");
  }

  return {
    rawValue: payload.SecretBinary,
    isBinary: true
  };
}

const createSecretRecord = db.transaction(({ name, description, rawValue, isBinary, versionId }) => {
  const existingSecret = statements.getSecretByName.get(name);

  if (existingSecret && !existingSecret.deleted_at) {
    throw createAwsError(
      "ResourceExistsException",
      `The operation failed because the secret ${name} already exists.`
    );
  }

  if (existingSecret && existingSecret.deleted_at) {
    throw createAwsError(
      "InvalidRequestException",
      `The secret ${name} is scheduled for deletion and cannot be recreated yet.`
    );
  }

  const now = nowIso();
  const encryptedValue = encrypt(rawValue);
  const result = statements.insertSecret.run(name, encryptedValue, description, now, now);

  statements.insertVersion.run(
    result.lastInsertRowid,
    versionId,
    encryptedValue,
    isBinary ? 1 : 0,
    serializeVersionStages(["AWSCURRENT"]),
    now
  );

  return statements.getSecretById.get(result.lastInsertRowid);
});

const writeSecretVersion = db.transaction((secret, { rawValue, isBinary, versionId, description }) => {
  const encryptedValue = encrypt(rawValue);
  const existingVersion = statements.getVersionById.get(secret.id, versionId);

  if (existingVersion) {
    if (
      existingVersion.secret_value === encryptedValue &&
      Boolean(existingVersion.is_binary) === Boolean(isBinary)
    ) {
      const parsedVersion = {
        ...existingVersion,
        is_binary: Boolean(existingVersion.is_binary),
        version_stages: parseVersionStages(existingVersion.version_stages)
      };

      if (typeof description === "string" && description !== secret.description) {
        const updatedAt = nowIso();
        statements.updateSecretDescription.run(description, updatedAt, secret.id);
        secret = statements.getSecretById.get(secret.id);
      }

      return {
        secret,
        version: parsedVersion
      };
    }

    throw createAwsError(
      "ResourceExistsException",
      "A version with this ClientRequestToken already exists for the secret."
    );
  }

  const nextDescription = typeof description === "string" ? description : secret.description;
  const versions = getSecretVersions(secret.id);

  for (const version of versions) {
    if (!version.version_stages.includes("AWSCURRENT")) {
      continue;
    }

    const nextStages = version.version_stages.filter((stage) => stage !== "AWSCURRENT");

    if (!nextStages.includes("AWSPREVIOUS")) {
      nextStages.push("AWSPREVIOUS");
    }

    statements.updateVersionStages.run(serializeVersionStages(nextStages), version.id);
  }

  const now = nowIso();

  statements.insertVersion.run(
    secret.id,
    versionId,
    encryptedValue,
    isBinary ? 1 : 0,
    serializeVersionStages(["AWSCURRENT"]),
    now
  );
  statements.updateSecretCurrent.run(encryptedValue, nextDescription, now, secret.id);

  return {
    secret: statements.getSecretById.get(secret.id),
    version: {
      ...statements.getVersionById.get(secret.id, versionId),
      is_binary: Boolean(isBinary),
      version_stages: ["AWSCURRENT"]
    }
  };
});

function updateSecretDescription(secret, description) {
  const nextDescription = typeof description === "string" ? description : secret.description;

  if (nextDescription === secret.description) {
    return secret;
  }

  const updatedAt = nowIso();
  statements.updateSecretDescription.run(nextDescription, updatedAt, secret.id);

  return statements.getSecretById.get(secret.id);
}

function scheduleSecretDeletion(secret, recoveryWindowInDays) {
  const deletionDate = new Date(Date.now() + recoveryWindowInDays * 24 * 60 * 60 * 1000).toISOString();
  const updatedAt = nowIso();

  statements.markSecretDeleted.run(deletionDate, updatedAt, secret.id);

  return statements.getSecretById.get(secret.id);
}

function restoreSecret(secret) {
  const updatedAt = nowIso();
  statements.restoreSecret.run(updatedAt, secret.id);
  return statements.getSecretById.get(secret.id);
}

const backfillLegacyVersions = db.transaction(() => {
  const secrets = statements.listSecrets.all();

  for (const secret of secrets) {
    const versions = statements.getVersions.all(secret.id);

    if (versions.length) {
      continue;
    }

    statements.insertVersion.run(
      secret.id,
      crypto.randomUUID(),
      secret.value,
      0,
      serializeVersionStages(["AWSCURRENT"]),
      secret.updated_at
    );
  }
});

function formatSecretListEntry(secret) {
  return {
    ARN: buildArn(secret.name),
    Name: secret.name,
    Description: secret.description || undefined,
    CreatedDate: toAwsTimestamp(secret.created_at),
    LastChangedDate: toAwsTimestamp(secret.updated_at),
    DeletedDate: secret.deleted_at ? toAwsTimestamp(secret.deleted_at) : undefined,
    SecretVersionsToStages: getVersionStagesMap(secret.id)
  };
}

function formatGetSecretValue(secret, version) {
  const response = {
    ARN: buildArn(secret.name),
    Name: secret.name,
    VersionId: version.version_id,
    VersionStages: version.version_stages,
    CreatedDate: toAwsTimestamp(version.created_at)
  };

  const decryptedValue = decrypt(version.secret_value);

  if (version.is_binary) {
    response.SecretBinary = decryptedValue;
  } else {
    response.SecretString = decryptedValue;
  }

  return response;
}

function handleGetSecretValue(payload) {
  const secret = getSecretByIdentifier(payload.SecretId);
  const version = findSecretVersion(secret.id, {
    versionId: payload.VersionId,
    versionStage: payload.VersionStage
  });

  return formatGetSecretValue(secret, version);
}

function handleListSecrets(payload) {
  const maxResults =
    payload.MaxResults === undefined ? 100 : Number(payload.MaxResults);

  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 100) {
    throw createAwsError("ValidationException", "MaxResults must be an integer from 1 to 100.");
  }

  const offset = decodeNextToken(payload.NextToken);
  let secrets = statements.listSecrets.all();

  if (!payload.IncludePlannedDeletion) {
    secrets = secrets.filter((secret) => !secret.deleted_at);
  }

  const pagedSecrets = secrets.slice(offset, offset + maxResults);
  const response = {
    SecretList: pagedSecrets.map(formatSecretListEntry)
  };

  if (offset + maxResults < secrets.length) {
    response.NextToken = encodeNextToken(offset + maxResults);
  }

  return response;
}

function handleCreateSecret(payload) {
  const name = requireNonEmptyString(payload.Name, "Name");
  const description = typeof payload.Description === "string" ? payload.Description : "";
  const { rawValue, isBinary } = pickSecretPayload(payload);
  const versionId =
    typeof payload.ClientRequestToken === "string" && payload.ClientRequestToken.trim()
      ? payload.ClientRequestToken.trim()
      : crypto.randomUUID();
  const secret = createSecretRecord({
    name,
    description,
    rawValue,
    isBinary,
    versionId
  });

  return {
    ARN: buildArn(secret.name),
    Name: secret.name,
    VersionId: versionId
  };
}

function handlePutSecretValue(payload) {
  const secret = getSecretByIdentifier(payload.SecretId);
  const { rawValue, isBinary } = pickSecretPayload(payload);
  const versionId =
    typeof payload.ClientRequestToken === "string" && payload.ClientRequestToken.trim()
      ? payload.ClientRequestToken.trim()
      : crypto.randomUUID();
  const result = writeSecretVersion(secret, {
    rawValue,
    isBinary,
    versionId
  });

  return {
    ARN: buildArn(result.secret.name),
    Name: result.secret.name,
    VersionId: result.version.version_id,
    VersionStages: result.version.version_stages
  };
}

function handleUpdateSecret(payload) {
  const secret = getSecretByIdentifier(payload.SecretId);
  const hasSecretString = Object.prototype.hasOwnProperty.call(payload, "SecretString");
  const hasSecretBinary = Object.prototype.hasOwnProperty.call(payload, "SecretBinary");
  const description = typeof payload.Description === "string" ? payload.Description : secret.description;

  if (hasSecretString || hasSecretBinary) {
    const { rawValue, isBinary } = pickSecretPayload(payload);
    const versionId =
      typeof payload.ClientRequestToken === "string" && payload.ClientRequestToken.trim()
        ? payload.ClientRequestToken.trim()
        : crypto.randomUUID();
    const result = writeSecretVersion(secret, {
      rawValue,
      isBinary,
      versionId,
      description
    });

    return {
      ARN: buildArn(result.secret.name),
      Name: result.secret.name,
      VersionId: result.version.version_id
    };
  }

  const updatedSecret = updateSecretDescription(secret, description);

  return {
    ARN: buildArn(updatedSecret.name),
    Name: updatedSecret.name
  };
}

function handleDescribeSecret(payload) {
  const secret = getSecretByIdentifier(payload.SecretId, { allowDeleted: true });

  return {
    ARN: buildArn(secret.name),
    Name: secret.name,
    Description: secret.description || undefined,
    CreatedDate: toAwsTimestamp(secret.created_at),
    DeletedDate: secret.deleted_at ? toAwsTimestamp(secret.deleted_at) : undefined,
    LastChangedDate: toAwsTimestamp(secret.updated_at),
    VersionIdsToStages: getVersionStagesMap(secret.id)
  };
}

function handleDeleteSecret(payload) {
  const secret = getSecretByIdentifier(payload.SecretId, { allowDeleted: true });

  if (payload.ForceDeleteWithoutRecovery && payload.RecoveryWindowInDays !== undefined) {
    throw createAwsError(
      "ValidationException",
      "ForceDeleteWithoutRecovery and RecoveryWindowInDays cannot both be set."
    );
  }

  if (payload.ForceDeleteWithoutRecovery) {
    statements.deleteSecret.run(secret.id);

    return {
      ARN: buildArn(secret.name),
      Name: secret.name,
      DeletionDate: Date.now() / 1000
    };
  }

  if (secret.deleted_at) {
    return {
      ARN: buildArn(secret.name),
      Name: secret.name,
      DeletionDate: toAwsTimestamp(secret.deleted_at)
    };
  }

  const recoveryWindowInDays =
    payload.RecoveryWindowInDays === undefined ? 30 : Number(payload.RecoveryWindowInDays);

  if (
    !Number.isInteger(recoveryWindowInDays) ||
    recoveryWindowInDays < 7 ||
    recoveryWindowInDays > 30
  ) {
    throw createAwsError(
      "ValidationException",
      "RecoveryWindowInDays must be an integer from 7 to 30."
    );
  }

  const deletedSecret = scheduleSecretDeletion(secret, recoveryWindowInDays);

  return {
    ARN: buildArn(deletedSecret.name),
    Name: deletedSecret.name,
    DeletionDate: toAwsTimestamp(deletedSecret.deleted_at)
  };
}

function handleRestoreSecret(payload) {
  const secret = getSecretByIdentifier(payload.SecretId, { allowDeleted: true });

  if (!secret.deleted_at) {
    throw createAwsError(
      "InvalidRequestException",
      "The secret is not scheduled for deletion."
    );
  }

  const restoredSecret = restoreSecret(secret);

  return {
    ARN: buildArn(restoredSecret.name),
    Name: restoredSecret.name
  };
}

const awsHandlers = {
  CreateSecret: handleCreateSecret,
  DeleteSecret: handleDeleteSecret,
  DescribeSecret: handleDescribeSecret,
  GetSecretValue: handleGetSecretValue,
  ListSecrets: handleListSecrets,
  PutSecretValue: handlePutSecretValue,
  RestoreSecret: handleRestoreSecret,
  UpdateSecret: handleUpdateSecret
};

app.get("/api/secrets", (req, res) => {
  const secrets = statements.listActiveSecrets.all().map((secret) => ({
    ...secret,
    value: decrypt(secret.value)
  }));

  res.json(secrets);
});

app.post("/create", (req, res) => {
  try {
    const name = requireNonEmptyString(req.body.name, "name");
    const value = normalizeUiSecretValue(req.body.value);

    const secret = createSecretRecord({
      name,
      description: "",
      rawValue: value,
      isBinary: false,
      versionId: crypto.randomUUID()
    });

    res.json({ success: true, id: secret.id, name: secret.name });
  } catch (error) {
    sendApiError(res, error);
  }
});

app.post("/update/:id", (req, res) => {
  try {
    const secret = getSecretByUiId(req.params.id);
    const value = normalizeUiSecretValue(req.body.value);

    writeSecretVersion(secret, {
      rawValue: value,
      isBinary: false,
      versionId: crypto.randomUUID()
    });

    res.json({ success: true });
  } catch (error) {
    sendApiError(res, error);
  }
});

app.post("/delete/:id", (req, res) => {
  try {
    const secret = getSecretByUiId(req.params.id);
    statements.deleteSecret.run(secret.id);

    res.json({ success: true });
  } catch (error) {
    sendApiError(res, error);
  }
});

app.post(["/aws", "/"], (req, res) => {
  const target = String(req.headers["x-amz-target"] || "");
  const operation = target.includes(".") ? target.split(".").pop() : target;
  const handler = awsHandlers[operation];

  if (!handler) {
    return sendAwsError(
      res,
      createAwsError("UnknownOperationException", `Unsupported operation: ${target || "unknown"}`)
    );
  }

  try {
    return sendAwsJson(res, handler(req.body || {}));
  } catch (error) {
    return sendAwsError(res, error);
  }
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public/index.html"));
});

// Initialize database and start server
(async () => {
  try {
    await db.initialize();
    
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");

    db.exec(`
    CREATE TABLE IF NOT EXISTS secrets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS secret_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      secret_id INTEGER NOT NULL,
      version_id TEXT NOT NULL,
      secret_value TEXT NOT NULL,
      is_binary INTEGER NOT NULL DEFAULT 0,
      version_stages TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(secret_id, version_id),
      FOREIGN KEY(secret_id) REFERENCES secrets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_secret_versions_secret_id_created_at
    ON secret_versions(secret_id, created_at DESC);
    `);

    function hasColumn(tableName, columnName) {
      return db
        .prepare(`PRAGMA table_info(${tableName})`)
        .all()
        .some((column) => column.name === columnName);
    }

    if (!hasColumn("secrets", "description")) {
      db.prepare("ALTER TABLE secrets ADD COLUMN description TEXT NOT NULL DEFAULT ''").run();
    }

    if (!hasColumn("secrets", "deleted_at")) {
      db.prepare("ALTER TABLE secrets ADD COLUMN deleted_at TEXT").run();
    }

    backfillLegacyVersions();

    app.listen(PORT, () => {
      console.log("Local Secrets Manager Started");
      console.log(`UI: http://localhost:${PORT}`);
      console.log(`AWS SDK Endpoint: http://localhost:${PORT}/aws`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
})();

