
const {
  SecretsManagerClient,
  GetSecretValueCommand,
  ListSecretsCommand
} = require("@aws-sdk/client-secrets-manager");

const endpoint =
  process.env.SECRETS_MANAGER_ENDPOINT || "http://localhost:3000/aws";
const secretId = process.env.SECRET_ID || "db/password";

const client = new SecretsManagerClient({
  region: "us-east-1",
  endpoint,
  credentials: {
    accessKeyId: "local",
    secretAccessKey: "local"
  }
});

async function test() {
  try {
    console.log(`Endpoint: ${endpoint}`);

    const list = await client.send(new ListSecretsCommand({}));
    console.log("Secrets:");
    console.log(list);

    const secret = await client.send(
      new GetSecretValueCommand({
        SecretId: secretId
      })
    );

    console.log("Secret Value:");
    console.log(secret);
  } catch (err) {
    console.error(err);
  }
}

test();
