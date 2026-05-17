
let secrets = [];
let selectedSecretId = null;
let createEditorMode = "json";
let listEditorMode = "json";
let envFilter = "";

function getStoredSelectedSecretId() {
  try {
    const stored = localStorage.getItem("selectedSecretId");
    const id = Number(stored);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

function setStoredSelectedSecretId(id) {
  try {
    if (id === null) {
      localStorage.removeItem("selectedSecretId");
    } else {
      localStorage.setItem("selectedSecretId", String(id));
    }
  } catch {
    // ignore storage errors
  }
}

function parseKeyValueText(input) {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  if (!lines.length) {
    throw new Error("Secret value is required.");
  }

  const result = {};

  for (const line of lines) {
    const separatorIndex = line.includes("=") ? line.indexOf("=") : line.indexOf(":");

    if (separatorIndex <= 0) {
      throw new Error("Each line must be in key=value or key:value format.");
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (!key) {
      throw new Error("Each key/value pair must have a key.");
    }

    result[key] = value;
  }

  return result;
}

function parseSecretObject(rawValue) {
  const trimmed = String(rawValue || "").trim();

  if (!trimmed) {
    throw new Error("Secret value is required.");
  }

  try {
    const parsed = JSON.parse(trimmed);

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Secret value must be a JSON object (key/value pairs).");
    }

    return parsed;
  } catch {
    return parseKeyValueText(trimmed);
  }
}

function parseSecretFromStoredValue(value) {
  try {
    const parsed = JSON.parse(String(value || "{}"));

    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Fall back below.
  }

  return parseKeyValueText(String(value || ""));
}

function objectToPrettyJson(value) {
  return JSON.stringify(value, null, 2);
}

function objectToStringJson(value) {
  return JSON.stringify(value);
}

function buildNameFromEnvironment() {
  const envSelect = document.getElementById("envPrefix");
  const customEnv = document.getElementById("customEnv");
  const secretKey = document.getElementById("secretKey");
  const nameInput = document.getElementById("name");

  const selectedEnv = envSelect.value === "custom" ? customEnv.value.trim() : envSelect.value;
  const keyName = secretKey.value.trim();

  if (!selectedEnv) {
    alert("Select or enter an environment prefix.");
    return;
  }

  if (!keyName) {
    alert("Enter secret key name.");
    return;
  }

  nameInput.value = `${selectedEnv}/${keyName}`;
}

function onEnvironmentChange() {
  const envSelect = document.getElementById("envPrefix");
  const customEnv = document.getElementById("customEnv");

  if (envSelect.value === "custom") {
    customEnv.style.display = "block";
  } else {
    customEnv.style.display = "none";
  }
}

function createKeyValueRow(tbodyId, key = "", value = "") {
  const tbody = document.getElementById(tbodyId);
  const row = document.createElement("tr");

  const keyCell = document.createElement("td");
  const keyInput = document.createElement("input");
  keyInput.type = "text";
  keyInput.className = "kv-key";
  keyInput.value = key;
  keyInput.placeholder = "key";
  keyCell.appendChild(keyInput);

  const valueCell = document.createElement("td");
  const valueInput = document.createElement("input");
  valueInput.type = "text";
  valueInput.className = "kv-value";
  valueInput.value = value;
  valueInput.placeholder = "value";
  valueCell.appendChild(valueInput);

  const actionCell = document.createElement("td");
  actionCell.className = "pair-actions-cell";

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "icon-btn";
  copyButton.title = "Copy pair";
  copyButton.setAttribute("aria-label", "Copy pair");
  copyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
  copyButton.addEventListener("click", async () => {
    const currentKey = String(keyInput.value || "").trim();
    const currentValue = String(valueInput.value || "").trim();

    if (!currentKey) {
      alert("Enter a key before copying.");
      return;
    }

    await navigator.clipboard.writeText(`${currentKey}=${currentValue}`);
  });
  actionCell.appendChild(copyButton);

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "icon-btn danger-icon";
  removeButton.title = "Remove pair";
  removeButton.setAttribute("aria-label", "Remove pair");
  removeButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
  removeButton.addEventListener("click", () => {
    row.remove();
  });
  actionCell.appendChild(removeButton);

  row.appendChild(keyCell);
  row.appendChild(valueCell);
  row.appendChild(actionCell);
  tbody.appendChild(row);
}

function fillKeyValueRows(tbodyId, data) {
  const tbody = document.getElementById(tbodyId);
  tbody.innerHTML = "";

  const entries = Object.entries(data || {});

  if (!entries.length) {
    createKeyValueRow(tbodyId);
    return;
  }

  for (const [key, value] of entries) {
    createKeyValueRow(tbodyId, key, String(value));
  }
}

function readKeyValueRows(tbodyId) {
  const tbody = document.getElementById(tbodyId);
  const result = {};
  let hasAtLeastOne = false;

  for (const row of tbody.querySelectorAll("tr")) {
    const keyInput = row.querySelector(".kv-key");
    const valueInput = row.querySelector(".kv-value");

    const key = String(keyInput ? keyInput.value : "").trim();
    const value = String(valueInput ? valueInput.value : "").trim();

    if (!key && !value) {
      continue;
    }

    if (!key) {
      throw new Error("Each key/value row must include a key.");
    }

    hasAtLeastOne = true;
    result[key] = value;
  }

  if (!hasAtLeastOne) {
    throw new Error("Add at least one key/value pair.");
  }

  return result;
}

function readKeyValueRowsLoose(tbodyId) {
  const tbody = document.getElementById(tbodyId);
  const result = {};

  for (const row of tbody.querySelectorAll("tr")) {
    const keyInput = row.querySelector(".kv-key");
    const valueInput = row.querySelector(".kv-value");

    const key = String(keyInput ? keyInput.value : "").trim();
    const value = String(valueInput ? valueInput.value : "").trim();

    if (!key && !value) {
      continue;
    }

    if (!key) {
      throw new Error("Each key/value row must include a key.");
    }

    result[key] = value;
  }

  return result;
}

function getCreateDraftObjectFromCurrentMode() {
  if (createEditorMode === "json") {
    const raw = document.getElementById("value").value.trim();
    return raw ? parseSecretObject(raw) : {};
  }

  return readKeyValueRowsLoose("createKvBody");
}

function setCreateModeRadio(mode) {
  const radio = document.querySelector(`input[name="createMode"][value="${mode}"]`);

  if (radio) {
    radio.checked = true;
  }
}

function onCreateEditorModeChange(mode) {
  if (createEditorMode === mode) {
    return;
  }

  let draftObject = {};

  try {
    draftObject = getCreateDraftObjectFromCurrentMode();
  } catch (error) {
    alert(error.message);
    setCreateModeRadio(createEditorMode);
    return;
  }

  if (mode === "json") {
    document.getElementById("value").value =
      Object.keys(draftObject).length > 0 ? objectToPrettyJson(draftObject) : "";
  } else {
    fillKeyValueRows("createKvBody", draftObject);
  }

  createEditorMode = mode;

  const jsonWrap = document.getElementById("createJsonWrap");
  const kvWrap = document.getElementById("createKvWrap");

  jsonWrap.style.display = mode === "json" ? "block" : "none";
  kvWrap.style.display = mode === "kv" ? "block" : "none";
}

function onListEditorModeChange(mode) {
  if (listEditorMode === mode) {
    return;
  }

  let draftObject = {};

  try {
    draftObject = getSelectedDraftObjectFromCurrentMode();
  } catch (error) {
    alert(error.message);
    setDetailModeRadio(listEditorMode);
    return;
  }

  listEditorMode = mode;
  renderSecrets();
  renderSelectedSecretPanel(draftObject);
}

function getSelectedSecret() {
  return secrets.find((secret) => secret.id === selectedSecretId) || null;
}

function setDetailModeRadio(mode) {
  const radio = document.querySelector(`input[name="listMode"][value="${mode}"]`);

  if (radio) {
    radio.checked = true;
  }
}

function getSelectedDraftObjectFromCurrentMode() {
  const secret = getSelectedSecret();

  if (!secret) {
    return {};
  }

  if (listEditorMode === "json") {
    const raw = document.getElementById("selectedSecretValue").value.trim();
    return raw ? parseSecretObject(raw) : {};
  }

  return readKeyValueRowsLoose("selectedKvBody");
}

function renderSelectedSecretPanel(overrideObject = null) {
  const panel = document.getElementById("selectedSecretPanel");
  const secret = getSelectedSecret();

  panel.innerHTML = "";

  if (!secret) {
    const emptyState = document.createElement("div");
    emptyState.className = "detail-empty";
    emptyState.innerHTML = `
      <h3>No secret selected</h3>
      <p>Select a secret from the list to view or edit its payload.</p>
    `;
    panel.appendChild(emptyState);
    return;
  }

  const payloadObject = overrideObject || parseSecretFromStoredValue(secret.value);

  const header = document.createElement("div");
  header.className = "detail-header";
  header.innerHTML = `
    <div>
      <div class="detail-kicker">Selected Secret</div>
      <h3>${secret.name}</h3>
      <div class="detail-meta">Updated ${new Date(secret.updated_at).toLocaleString()}</div>
    </div>
    <div class="detail-actions"></div>
  `;

  const actionHost = header.querySelector(".detail-actions");

  const saveButton = document.createElement("button");
  saveButton.type = "button";
  saveButton.className = "icon-btn";
  saveButton.title = "Save changes";
  saveButton.setAttribute("aria-label", "Save changes");
  saveButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.04a1.003 1.003 0 0 0 0-1.42l-2.5-2.5a1.003 1.003 0 0 0-1.42 0L14.96 5.1l3.75 3.75 1.99-1.64z"/></svg>';
  saveButton.addEventListener("click", saveSelectedSecret);
  actionHost.appendChild(saveButton);

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "icon-btn";
  copyButton.title = "Copy secret JSON";
  copyButton.setAttribute("aria-label", "Copy secret JSON");
  copyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
  copyButton.addEventListener("click", copySelectedSecret);
  actionHost.appendChild(copyButton);

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "icon-btn danger-icon";
  deleteButton.title = "Delete secret";
  deleteButton.setAttribute("aria-label", "Delete secret");
  deleteButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
  deleteButton.addEventListener("click", () => deleteSecret(secret.id));
  actionHost.appendChild(deleteButton);

  panel.appendChild(header);

  const modeBar = document.createElement("div");
  modeBar.className = "editor-toggle compact-toggle";
  modeBar.innerHTML = `
    <span>Editor Mode:</span>
    <label><input type="radio" name="listMode" value="json" ${listEditorMode === "json" ? "checked" : ""} /> JSON</label>
    <label><input type="radio" name="listMode" value="kv" ${listEditorMode === "kv" ? "checked" : ""} /> Key/Value Table</label>
  `;
  panel.appendChild(modeBar);

  modeBar.querySelectorAll('input[name="listMode"]').forEach((radio) => {
    radio.addEventListener("change", (event) => onListEditorModeChange(event.target.value));
  });

  const help = document.createElement("p");
  help.className = "help-text";
  help.textContent = "Edit only this secret here. Switch modes to review the same payload in JSON or key/value form.";
  panel.appendChild(help);

  const bodyWrap = document.createElement("div");
  bodyWrap.className = "detail-body";

  if (listEditorMode === "json") {
    const editor = document.createElement("textarea");
    editor.id = "selectedSecretValue";
    editor.className = "secret-editor detail-editor";
    editor.value = objectToPrettyJson(payloadObject);
    bodyWrap.appendChild(editor);
  } else {
    const kvWrap = document.createElement("div");
    kvWrap.className = "kv-editor-wrap";

    const kvTable = document.createElement("table");
    kvTable.className = "kv-table kv-table-inline";
    kvTable.innerHTML = '<tbody id="selectedKvBody"></tbody>';
    kvWrap.appendChild(kvTable);

    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "secondary small btn-with-icon";
    addButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 11H13V5h-2v6H5v2h6v6h2v-6h6z"/></svg><span>Add Pair</span>';
    addButton.addEventListener("click", () => createKeyValueRow("selectedKvBody"));
    kvWrap.appendChild(addButton);
    bodyWrap.appendChild(kvWrap);
  }

  panel.appendChild(bodyWrap);

  if (listEditorMode === "kv") {
    fillKeyValueRows("selectedKvBody", payloadObject);
  }
}

function selectSecret(secretId) {
  selectedSecretId = secretId;
  setStoredSelectedSecretId(secretId);
  envFilter = "";
  updateBarVisibility();
  renderSecrets();
}

function showSelectedSecret() {
  // Scroll to the selected secret panel
  const panel = document.getElementById("selectedSecretPanel");
  if (panel) {
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function editSelectedSecret() {
  // Focus on the selected secret panel and highlight it
  const panel = document.getElementById("selectedSecretPanel");
  if (panel) {
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    panel.style.borderColor = "#ec7211";
    panel.style.borderWidth = "2px";
    setTimeout(() => {
      panel.style.borderColor = "";
      panel.style.borderWidth = "";
    }, 2000);
  }
}

function addNewSecret() {
  // Deselect current secret to show create form
  selectedSecretId = null;
  updateBarVisibility();
  renderSecrets();
  renderSelectedSecretPanel();
  
  // Focus on the name input
  document.getElementById("name").focus();
}

function updateBarVisibility() {
  // Always show the unified bar with dropdown and input
  updateEnvFilterDropdown();
}

function updateEnvFilterDropdown() {
  const filterSelect = document.getElementById("envFilter");
  
  // Show all secret names sorted
  filterSelect.innerHTML = '';
  const sortedSecrets = [...secrets].sort((a, b) => a.name.localeCompare(b.name));
  sortedSecrets.forEach((secret) => {
    const option = document.createElement("option");
    option.value = secret.id;
    option.textContent = secret.name;
    filterSelect.appendChild(option);
  });
  
  // Set value to current selected secret
  if (selectedSecretId) {
    filterSelect.value = selectedSecretId;
  }
}

function onEnvFilterChange() {
  const filterSelect = document.getElementById("envFilter");
  const selectedId = parseInt(filterSelect.value, 10);
  
  if (selectedId) {
    selectSecret(selectedId);
  }
}

async function loadSecrets() {
  const res = await fetch("/api/secrets");
  secrets = await res.json();

  if (!selectedSecretId) {
    selectedSecretId = getStoredSelectedSecretId();
  }

  if (selectedSecretId && !secrets.some((secret) => secret.id === selectedSecretId)) {
    selectedSecretId = null;
    setStoredSelectedSecretId(null);
  }

  // Auto-select first secret if none selected and secrets exist
  if (!selectedSecretId && secrets.length) {
    selectedSecretId = secrets[0].id;
    setStoredSelectedSecretId(selectedSecretId);
  }

  updateBarVisibility();
  updateEnvFilterDropdown();
  renderSecrets();
  renderSelectedSecretPanel();
}

function renderSecrets() {
  renderSelectedSecretPanel();
}

function buildSelectedSecretPayload() {
  if (listEditorMode === "json") {
    const raw = document.getElementById("selectedSecretValue").value;
    return objectToStringJson(parseSecretObject(raw));
  }

  return objectToStringJson(readKeyValueRows("selectedKvBody"));
}

async function createSecret() {
  const name = document.getElementById("name").value.trim();

  if (!name) {
    alert("Enter a secret name.");
    return;
  }

  const response = await fetch("/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ name, value: objectToStringJson({}) })
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    alert(payload.error || "Failed to create secret.");
    return;
  }

  const payload = await response.json().catch(() => ({}));
  document.getElementById("name").value = "";
  selectedSecretId = payload.id || null;
  setStoredSelectedSecretId(selectedSecretId);

  await loadSecrets();
}

async function saveSelectedSecret() {
  const secret = getSelectedSecret();

  if (!secret) {
    alert("Select a secret first.");
    return;
  }

  let value;

  try {
    value = buildSelectedSecretPayload();
  } catch (error) {
    alert(error.message);
    return;
  }

  const response = await fetch(`/update/${secret.id}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ value })
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    alert(payload.error || "Failed to update secret.");
    return;
  }

  selectedSecretId = secret.id;
  await loadSecrets();
}

async function updateSecret() {
  await saveSelectedSecret();
}

async function copySecret(id) {
  try {
    const secret = secrets.find((item) => item.id === id);

    if (!secret) {
      return;
    }

    const payload = parseSecretFromStoredValue(secret.value);
    await navigator.clipboard.writeText(objectToPrettyJson(payload));
  } catch (error) {
    alert(error.message || "Failed to copy secret JSON.");
  }
}

async function copySelectedSecret() {
  try {
    const payload = getSelectedDraftObjectFromCurrentMode();
    await navigator.clipboard.writeText(objectToPrettyJson(payload));
  } catch (error) {
    alert(error.message || "Failed to copy secret JSON.");
  }
}

async function deleteSecret(id) {
  const targetSecretId = typeof id === "number" ? id : selectedSecretId;

  if (!targetSecretId) {
    return;
  }

  if (!confirm("Delete this secret?")) {
    return;
  }

  await fetch(`/delete/${targetSecretId}`, {
    method: "POST"
  });

  if (selectedSecretId === targetSecretId) {
    selectedSecretId = null;
  }

  await loadSecrets();
}

window.selectSecret = selectSecret;
window.onListEditorModeChange = onListEditorModeChange;
window.createSecret = createSecret;
window.onEnvFilterChange = onEnvFilterChange;
window.saveSelectedSecret = saveSelectedSecret;
window.updateSecret = updateSecret;
window.deleteSecret = deleteSecret;
window.copySecret = copySecret;
window.copySelectedSecret = copySelectedSecret;
window.createKeyValueRow = createKeyValueRow;

loadSecrets();
