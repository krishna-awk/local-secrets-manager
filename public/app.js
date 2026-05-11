
let secrets = [];

async function loadSecrets() {
  const res = await fetch("/api/secrets");
  secrets = await res.json();

  renderSecrets();
}

function renderSecrets() {
  const table = document.getElementById("secretTable");
  const search = document.getElementById("search").value.toLowerCase();

  table.innerHTML = "";

  secrets
    .filter(s => s.name.toLowerCase().includes(search))
    .forEach(secret => {
      table.innerHTML += `
        <tr>
          <td>${secret.name}</td>
          <td>
            <input id="value-${secret.id}" value="${secret.value}" />
          </td>
          <td>${new Date(secret.updated_at).toLocaleString()}</td>
          <td>
            <button onclick="updateSecret(${secret.id})">Update</button>
            <button class="danger" onclick="deleteSecret(${secret.id})">Delete</button>
          </td>
        </tr>
      `;
    });
}

async function createSecret() {
  const name = document.getElementById("name").value;
  const value = document.getElementById("value").value;

  await fetch("/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ name, value })
  });

  document.getElementById("name").value = "";
  document.getElementById("value").value = "";

  await loadSecrets();
}

async function updateSecret(id) {
  const value = document.getElementById(`value-${id}`).value;

  await fetch(`/update/${id}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ value })
  });

  await loadSecrets();
}

async function deleteSecret(id) {
  if (!confirm("Delete this secret?")) return;

  await fetch(`/delete/${id}`, {
    method: "POST"
  });

  await loadSecrets();
}

loadSecrets();
