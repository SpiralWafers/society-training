const MODULE_ID = "society-training";
const STORAGE_VERSION = 1;
const SOCIETIES = Object.freeze(["Rococo", "Stuart", "Briller", "Mudéjar", "Thule"]);
const MANUAL_AVAILABILITY = Object.freeze(["Available", "Unavailable"]);
const COLLECTIONS = Object.freeze(["masters", "students", "catalogue", "training", "downtime", "activity", "errors"]);
const mutationQueues = new Map();

function assertCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error(`${MODULE_ID} | Unknown collection: ${name}`);
}
function cloneData(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}
function assertRecords(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${MODULE_ID} | ${label} must be an object keyed by record ID.`);
  }
}
function queueMutation(name, operation) {
  const previous = mutationQueues.get(name) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  mutationQueues.set(name, next);
  return next.finally(() => {
    if (mutationQueues.get(name) === next) mutationQueues.delete(name);
  });
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function getHtmlRoot(html) {
  return html instanceof HTMLElement ? html : (html?.[0] ?? html);
}

function formatSleightDescription(value, title = "") {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const safeInput = foundry.utils.sanitizeHTML
    ? foundry.utils.sanitizeHTML(raw)
    : raw.replace(/\r?\n/g, "<br>");
  const template = document.createElement("template");
  template.innerHTML = safeInput;

  // The Compendium descriptions often repeat the Item name as their first line.
  // The detail heading already displays it with the red accent, so remove that
  // duplicate while keeping the following action/cost metadata intact.
  const firstBreak = template.content.querySelector("br");
  const firstBlock = template.content.firstElementChild;
  if (title && firstBreak && firstBlock) {
    const firstLine = (() => {
      const collect = node => {
        if (node === firstBreak) return "";
        if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
        if (node.nodeType !== Node.ELEMENT_NODE) return "";
        if (node.tagName.toLowerCase() === "br") return "";
        return [...node.childNodes].map(collect).join("");
      };
      const parts = [];
      for (const node of template.content.childNodes) {
        if (node === firstBreak) break;
        parts.push(collect(node));
      }
      return parts.join("").trim();
    })();
    if (firstLine.replace(/\s+/g, " ").toLocaleLowerCase() === String(title).trim().toLocaleLowerCase()) {
      const range = document.createRange();
      range.setStart(firstBlock, 0);
      range.setEndBefore(firstBreak);
      range.deleteContents();
      firstBreak.remove();
    }
  }

  const allowedTags = new Set(["p", "strong", "b", "em", "i", "br", "ul", "ol", "li", "h3", "h4", "blockquote"]);
  const renderNode = node => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHTML(node.nodeValue ?? "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const tag = node.tagName.toLowerCase();
    if (["script", "style", "iframe", "object", "svg"].includes(tag)) return "";
    const children = [...node.childNodes].map(renderNode).join("");
    if (tag === "br") return "<br>";
    return allowedTags.has(tag) ? `<${tag}>${children}</${tag}>` : children;
  };
  return [...template.content.childNodes].map(renderNode).join("").trim();
}

function getEligibleNPCs() {
  return [...game.actors]
    .filter(actor => actor.type === "npc")
    .sort((a, b) => a.name.localeCompare(b.name));
}

class MasterManagementDialog {
  constructor() {
    this.selectedMasterId = null;
    this.dialog = null;
  }

  async render() {
    if (!game.user?.isGM) {
      ui.notifications.warn("Only the GM can manage Society Masters.");
      return;
    }

    const masters = await game.societyTraining.storage.getCollection("masters");
    const registeredByActor = new Map(
      Object.values(masters)
        .filter(master => !master.archived)
        .map(master => [master.actorId, master])
    );
    const npcs = getEligibleNPCs();

    if (this.selectedMasterId && !Object.values(masters).some(m => m.id === this.selectedMasterId)) {
      this.selectedMasterId = null;
    }

    const selected = this.selectedMasterId ? masters[this.selectedMasterId] : null;
    const selectedActor = selected ? game.actors.get(selected.actorId) : null;

    const rows = npcs.length
      ? npcs.map(actor => {
          const registered = registeredByActor.get(actor.id);
          const isSelected = registered && registered.id === this.selectedMasterId;
          const status = registered
            ? `<span class="st-status registered">Registered</span>`
            : `<span class="st-status available">Not registered</span>`;
          const action = registered
            ? `<button type="button" class="st-select-master" data-master-id="${escapeHTML(registered.id)}">View Master</button>`
            : `<button type="button" class="st-register-master" data-actor-id="${escapeHTML(actor.id)}">Register</button>`;
          return `
            <div class="st-npc-row ${isSelected ? "selected" : ""}">
              <img src="${escapeHTML(actor.img)}" alt="">
              <div class="st-npc-info">
                <strong>${escapeHTML(actor.name)}</strong>
                ${status}
              </div>
              ${action}
            </div>`;
        }).join("")
      : `<p class="st-empty">No eligible NPC Actors were found in this world.</p>`;

    const currentSociety = SOCIETIES.includes(selected?.society) ? selected.society : "";
    const currentAvailability = selected?.availability === "Unavailable" ? "Unavailable" : "Available";
    const societyOptions = ["<option value=\"\">Unassigned</option>", ...SOCIETIES.map(society =>
      `<option value="${escapeHTML(society)}" ${currentSociety === society ? "selected" : ""}>${escapeHTML(society)}</option>`
    )].join("");

    const detail = selected
      ? `<section class="st-master-detail">
          <h3>Master Profile</h3>
          <div class="st-detail-header">
            <img src="${escapeHTML(selectedActor?.img ?? selected.portrait ?? "")}" alt="">
            <div><strong>${escapeHTML(selected.displayName ?? selected.name ?? selectedActor?.name ?? "Unnamed Master")}</strong>
            <span>${escapeHTML(selected.society ?? "Unassigned")} Society</span></div>
          </div>
          <form class="st-master-profile-form" data-master-id="${escapeHTML(selected.id)}">
            <label for="st-display-name">Display Name</label>
            <input id="st-display-name" name="displayName" type="text" maxlength="100" required value="${escapeHTML(selected.displayName ?? selected.name ?? selectedActor?.name ?? "")}">
            <label for="st-society">Society</label>
            <select id="st-society" name="society">${societyOptions}</select>
            <label for="st-availability">Availability</label>
            <select id="st-availability" name="availability">
              <option value="Available" ${currentAvailability === "Available" ? "selected" : ""}>Available</option>
              <option value="Unavailable" ${currentAvailability === "Unavailable" ? "selected" : ""}>Unavailable</option>
            </select>
            <p class="st-note">Busy status will be assigned automatically while this Master is teaching a student.</p>
            <button type="submit" class="st-save-profile">Save Profile</button>
          </form>
          <dl class="st-registration-info">
            <dt>Actor</dt><dd>${escapeHTML(selectedActor?.name ?? "Actor not found")}</dd>
            <dt>Registration</dt><dd>Registered</dd>
          </dl>
        </section>`
      : `<section class="st-master-detail st-detail-empty">
          <h3>Master Details</h3>
          <p>Select a registered Master to inspect and edit its profile.</p>
        </section>`;

    const content = `
      <div class="society-training-master-manager">
        <div class="st-manager-toolbar"><p class="st-intro">Register existing NPC Actors as Society Masters. All eligible NPCs remain visible here, including those already registered.</p><button type="button" class="st-open-catalogue">Teaching Catalogue</button></div>
        <div class="st-manager-columns">
          <section class="st-npc-list">
            <h3>World NPCs <span>${npcs.length}</span></h3>
            <div class="st-npc-rows">${rows}</div>
          </section>
          ${detail}
        </div>
      </div>`;

    const dialogData = {
      title: "Society Training — Master Management",
      content,
      buttons: {
        close: { label: "Close" }
      },
      default: "close",
      render: html => this.activateListeners(html)
    };

    if (this.dialog) {
      this.dialog.data.content = content;
      this.dialog.render(true);
    } else {
      this.dialog = new Dialog(dialogData, { width: 760, height: 620, resizable: true });
      this.dialog.render(true);
      this.dialog.addEventListener?.("close", () => { this.dialog = null; });
    }
  }

  activateListeners(html) {
    const root = getHtmlRoot(html);
    root.querySelectorAll(".st-open-catalogue").forEach(button => {
      button.addEventListener("click", () => game.societyTraining.openTeachingCatalogue());
    });
    root.querySelectorAll(".st-register-master").forEach(button => {
      button.addEventListener("click", async event => {
        const actorId = event.currentTarget.dataset.actorId;
        await this.registerActor(actorId);
      });
    });
    root.querySelectorAll(".st-select-master").forEach(button => {
      button.addEventListener("click", async event => {
        this.selectedMasterId = event.currentTarget.dataset.masterId;
        await this.render();
      });
    });
    root.querySelectorAll(".st-master-profile-form").forEach(form => {
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const formData = new FormData(form);
        await this.saveMasterProfile(form.dataset.masterId, {
          displayName: String(formData.get("displayName") ?? "").trim(),
          society: String(formData.get("society") ?? ""),
          availability: String(formData.get("availability") ?? "Available")
        });
      });
    });
  }

  async saveMasterProfile(masterId, changes) {
    const masters = await game.societyTraining.storage.getCollection("masters");
    const master = masters[masterId];
    if (!master || master.archived) {
      ui.notifications.error("That Society Master could not be found.");
      return;
    }
    if (!changes.displayName || changes.displayName.length > 100) {
      ui.notifications.warn("Enter a display name between 1 and 100 characters.");
      return;
    }
    if (changes.society && !SOCIETIES.includes(changes.society)) {
      ui.notifications.error("Select a valid Society.");
      return;
    }
    if (!MANUAL_AVAILABILITY.includes(changes.availability)) {
      ui.notifications.error("Select a valid availability status.");
      return;
    }

    const updated = {
      ...master,
      displayName: changes.displayName,
      society: changes.society || "Unassigned",
      availability: changes.availability,
      updatedAt: new Date().toISOString()
    };
    await game.societyTraining.storage.upsert("masters", updated);
    ui.notifications.info(`${updated.displayName}'s profile has been saved.`);
    await this.render();
  }

  async registerActor(actorId) {
    const actor = game.actors.get(actorId);
    if (!actor || actor.type !== "npc") {
      ui.notifications.error("That Actor is no longer an eligible NPC.");
      return;
    }

    const masters = await game.societyTraining.storage.getCollection("masters");
    const existing = Object.values(masters).find(master => master.actorId === actor.id && !master.archived);
    if (existing) {
      this.selectedMasterId = existing.id;
      ui.notifications.info(`${actor.name} is already registered as a Master.`);
      await this.render();
      return;
    }

    const now = new Date().toISOString();
    const record = {
      id: foundry.utils.randomID(),
      actorId: actor.id,
      actorUuid: actor.uuid,
      name: actor.name,
      displayName: actor.name,
      portrait: actor.img,
      society: "Unassigned",
      availability: "Available",
      archived: false,
      createdAt: now,
      updatedAt: now
    };

    await game.societyTraining.storage.upsert("masters", record);
    this.selectedMasterId = record.id;
    ui.notifications.info(`${actor.name} has been registered as a Society Master.`);
    await this.render();
  }
}


const STANDARD_CATEGORIES = Object.freeze([
  "Basic Sleights", "Advanced Sleights", "Ultimate Sleights",
  "Basic Magic", "Intermediate Magic", "Expert Magic"
]);
const SPECIAL_FOLDER_NAMES = Object.freeze(["(T) Special Magic", "(T) Special Sleights"]);

function folderPath(folder) {
  const names = [];
  let current = folder;
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.name) names.unshift(current.name);
    current = current.parent ?? (current.folder ? game.folders?.get(current.folder) : null);
  }
  return names;
}

function itemCompendiumPath(pack, item) {
  const parts = [];
  const packFolder = typeof pack.folder === "string" ? game.folders?.get(pack.folder) : pack.folder;
  if (packFolder) parts.push(...folderPath(packFolder));
  parts.push(pack.metadata?.label ?? pack.title ?? pack.collection);
  if (item.folder) {
    const itemFolder = typeof item.folder === "string" ? (pack.folders?.get(item.folder) ?? game.folders?.get(item.folder)) : item.folder;
    if (itemFolder?.name) parts.push(...folderPath(itemFolder));
  }
  return parts.filter(Boolean);
}

function isSpecialPath(path) {
  return path.some(part => SPECIAL_FOLDER_NAMES.includes(part));
}

function isStandardPath(path) {
  if (isSpecialPath(path)) return false;
  // Treat the standard Sleight Commands and Spells > Magic branches as shared
  // catalogues, so new entries placed anywhere inside those branches are found.
  const hasSleightBranch = path.includes("Sleight Commands");
  const hasMagicBranch = path.includes("Spells") && path.includes("Magic");
  return hasSleightBranch || hasMagicBranch || path.some(part => STANDARD_CATEGORIES.includes(part));
}

let standardCatalogueCache = null;
let standardCatalogueScanPromise = null;

async function scanStandardCatalogue({ force = false } = {}) {
  if (!force && standardCatalogueCache) return standardCatalogueCache;
  if (!force && standardCatalogueScanPromise) return standardCatalogueScanPromise;

  standardCatalogueScanPromise = (async () => {
    const found = [];
    const errors = [];
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      try {
        // Compendium indexes already contain the fields needed for discovery.
        // Resolve folder metadata from the pack rather than loading every Item document.
        const index = await pack.getIndex({ fields: ["name", "type", "img", "folder"] });
        for (const entry of index) {
          const folder = entry.folder
            ? (pack.folders?.get(entry.folder) ?? game.folders?.get(entry.folder))
            : null;
          const path = [
            ...(typeof pack.folder === "string"
              ? folderPath(game.folders?.get(pack.folder))
              : folderPath(pack.folder)),
            pack.metadata?.label ?? pack.title ?? pack.collection,
            ...(folder ? folderPath(folder) : [])
          ].filter(Boolean);
          if (!isStandardPath(path)) continue;
          found.push({
            uuid: `Compendium.${pack.collection}.Item.${entry._id}`,
            name: entry.name,
            type: entry.type,
            img: entry.img,
            path: path.join(" > ")
          });
        }
      } catch (error) {
        errors.push(`${pack.metadata?.label ?? pack.collection}: ${error.message}`);
      }
    }
    found.sort((a, b) => a.name.localeCompare(b.name));
    standardCatalogueCache = { found, errors };
    return standardCatalogueCache;
  })();

  try {
    return await standardCatalogueScanPromise;
  } finally {
    standardCatalogueScanPromise = null;
  }
}

class TeachingCatalogueDialog {
  constructor() {
    this.dialog = null;
    this.scanResult = null;
    this.notice = "";
  }

  async render({ refreshStandard = true } = {}) {
    if (!game.user?.isGM) {
      ui.notifications.warn("Only the GM can manage the Teaching Catalogue.");
      return;
    }
    if (refreshStandard) {
      try { this.scanResult = await scanStandardCatalogue(); }
      catch (error) { this.scanResult = { found: [], errors: [error.message] }; }
    }
    const [masters, catalogue] = await Promise.all([
      game.societyTraining.storage.getCollection("masters"),
      game.societyTraining.storage.getCollection("catalogue")
    ]);
    const activeMasters = Object.values(masters).filter(master => !master.archived);
    const specials = Object.values(catalogue).filter(entry => entry.kind === "special");
    const standardCount = this.scanResult?.found?.length;
    const standardSummary = standardCount === undefined
      ? "Standard content is discovered from the configured Basic, Advanced, and Magic Compendium folders when you refresh the catalogue."
      : `${standardCount} standard Items detected. Standard content is available to every registered Master automatically.`;

    const specialRows = specials.length ? specials.map(entry => {
      const assigned = new Set(entry.masterIds ?? []);
      const assignmentControls = activeMasters.map(master => `
        <label class="st-assignment-option"><input type="checkbox" data-special-id="${escapeHTML(entry.id)}" data-master-id="${escapeHTML(master.id)}" ${assigned.has(master.id) ? "checked" : ""}> ${escapeHTML(master.displayName ?? master.name)}</label>
      `).join("");
      return `<article class="st-special-entry">
        <div class="st-special-entry-heading"><img src="${escapeHTML(entry.img ?? "icons/svg/book.svg")}" alt=""><div><strong>${escapeHTML(entry.name)}</strong><small>${escapeHTML(entry.path ?? "Teacher-exclusive Compendium Item")}</small></div><button type="button" class="st-remove-special" data-special-id="${escapeHTML(entry.id)}">Remove</button></div>
        <div class="st-assignment-list"><strong>Masters who can teach this:</strong>${assignmentControls || `<em>No registered Masters yet.</em>`}</div>
      </article>`;
    }).join("") : `<p class="st-empty">No Special Sleights or Special Spells have been added yet. Drag one from its (T) Special Compendium folder into the drop area above.</p>`;

    const errors = this.scanResult?.errors?.length
      ? `<details class="st-scan-errors"><summary>${this.scanResult.errors.length} Compendium scan warning(s)</summary><ul>${this.scanResult.errors.map(error => `<li>${escapeHTML(error)}</li>`).join("")}</ul></details>` : "";

    const content = `<div class="society-training-catalogue">
      <p class="st-intro">Manage what each Society Master can teach. Standard Sleights and Spells are shared automatically; Teacher-exclusive content must be added and assigned manually.</p>
      <section class="st-catalogue-section">
        <div class="st-catalogue-section-heading"><h3>Standard Catalogue</h3><button type="button" class="st-refresh-standard">Refresh Compendiums</button></div>
        <p>${escapeHTML(standardSummary)}</p>
        <div class="st-source-paths"><div><strong>Standard Sleights</strong><span>Kingdom Hearts Compendium &gt; Sleights &gt; Sleight Commands</span></div><div><strong>Standard Spells</strong><span>Kingdom Hearts Compendium &gt; Spells &gt; Magic</span></div></div>
        ${this.scanResult?.found?.length ? `<div class="st-standard-results"><strong>Detected standard content</strong><ul>${this.scanResult.found.map(item => `<li>${escapeHTML(item.name)} <small>— ${escapeHTML(item.path)}</small></li>`).join("")}</ul></div>` : ""}
        ${errors}
      </section>
      <section class="st-catalogue-section">
        <h3>Teacher-exclusive Catalogue</h3>
        <p>Drag an Item from one of these folders into the area below. After registration, select which Masters may teach it.</p>
        <div class="st-source-paths"><div><strong>Special Magic</strong><span>Kingdom Hearts Compendium &gt; Spells &gt; Magic &gt; (T) Special Magic</span></div><div><strong>Special Sleights</strong><span>Kingdom Hearts Compendium &gt; Sleights &gt; Sleight Commands &gt; (T) Special Sleights</span></div></div>
        <div class="st-drop-zone" data-drop-zone="special"><span class="st-drop-icon">＋</span><strong>Drop a Special Sleight or Spell here</strong><small>Only Items from the two (T) Special folders are accepted.</small></div>
        <div class="st-special-list">${specialRows}</div>
      </section>
      ${this.notice ? `<p class="st-catalogue-notice">${escapeHTML(this.notice)}</p>` : ""}
    </div>`;

    const data = { title: "Society Training — Teaching Catalogue", content, buttons: { close: { label: "Close" } }, default: "close", render: html => this.activateListeners(html) };
    if (this.dialog) {
      this.dialog.data.content = content;
      this.dialog.render(true);
    } else {
      this.dialog = new Dialog(data, { width: 780, height: 720, resizable: true });
      this.dialog.render(true);
      this.dialog.addEventListener?.("close", () => { this.dialog = null; });
    }
  }

  activateListeners(html) {
    const root = getHtmlRoot(html);
    root.querySelector(".st-refresh-standard")?.addEventListener("click", async () => {
      const button = root.querySelector(".st-refresh-standard");
      button.disabled = true;
      button.textContent = "Scanning…";
      try {
        this.scanResult = await scanStandardCatalogue({ force: true });
        this.notice = `Compendium scan complete: ${this.scanResult.found.length} standard Items detected.`;
      } catch (error) {
        this.notice = `Compendium scan failed: ${error.message}`;
        ui.notifications.error(this.notice);
      }
      await this.render({ refreshStandard: false });
    });
    const dropZone = root.querySelector("[data-drop-zone='special']");
    if (dropZone) {
      dropZone.addEventListener("dragover", event => { event.preventDefault(); dropZone.classList.add("drag-over"); });
      dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
      dropZone.addEventListener("drop", async event => {
        event.preventDefault();
        dropZone.classList.remove("drag-over");
        await this.registerDroppedItem(event.dataTransfer);
      });
    }
    root.querySelectorAll("input[data-special-id][data-master-id]").forEach(input => {
      input.addEventListener("change", async event => {
        const { specialId, masterId } = event.currentTarget.dataset;
        const catalogue = await game.societyTraining.storage.getCollection("catalogue");
        const entry = catalogue[specialId];
        if (!entry) return;
        const ids = new Set(entry.masterIds ?? []);
        if (event.currentTarget.checked) ids.add(masterId); else ids.delete(masterId);
        entry.masterIds = [...ids];
        entry.updatedAt = new Date().toISOString();
        await game.societyTraining.storage.upsert("catalogue", entry);
        ui.notifications.info(`${entry.name}: Master assignments updated.`);
      });
    });
    root.querySelectorAll(".st-remove-special").forEach(button => {
      button.addEventListener("click", async event => {
        const id = event.currentTarget.dataset.specialId;
        const entry = await game.societyTraining.storage.getRecord("catalogue", id);
        if (!entry) return;
        const confirmed = await Dialog.confirm({ title: "Remove Special Catalogue Entry", content: `<p>Remove <strong>${escapeHTML(entry.name)}</strong> from the Teaching Catalogue? This does not delete the original Compendium Item.</p>` });
        if (!confirmed) return;
        await game.societyTraining.storage.remove("catalogue", id);
        this.notice = `${entry.name} was removed from the Teaching Catalogue. The Compendium Item was not changed.`;
        await this.render({ refreshStandard: false });
      });
    });
  }

  async registerDroppedItem(dataTransfer) {
    const raw = dataTransfer?.getData("text/plain");
    if (!raw) {
      ui.notifications.warn("Could not read the dropped Compendium Item. Drag the Item itself from the Compendium directory.");
      return;
    }
    let dragData;
    try { dragData = JSON.parse(raw); } catch {
      ui.notifications.warn("The dropped content was not a valid Foundry Item reference.");
      return;
    }
    if (dragData.type !== "Item" || !dragData.uuid) {
      ui.notifications.warn("Only Item documents can be added to the Teacher-exclusive Catalogue.");
      return;
    }
    const item = await fromUuid(dragData.uuid);
    if (!item || item.documentName !== "Item" || !item.pack) {
      ui.notifications.warn("Please drag an Item directly from a Compendium pack.");
      return;
    }
    const pack = game.packs.get(item.pack);
    const path = itemCompendiumPath(pack, item);
    if (!isSpecialPath(path)) {
      ui.notifications.warn("That Item is not inside (T) Special Magic or (T) Special Sleights. Standard content is shared automatically.");
      return;
    }
    const catalogue = await game.societyTraining.storage.getCollection("catalogue");
    const existing = Object.values(catalogue).find(entry => entry.sourceUuid === item.uuid);
    if (existing) {
      this.notice = `${item.name} is already registered. Select its Master assignments below.`;
      await this.render({ refreshStandard: false });
      return;
    }
    const now = new Date().toISOString();
    const entry = {
      id: foundry.utils.randomID(),
      kind: "special",
      category: path.includes("(T) Special Magic") ? "Special Spell" : "Special Sleight",
      sourceUuid: item.uuid,
      name: item.name,
      type: item.type,
      img: item.img,
      description: item.system?.description?.value ?? item.system?.description ?? "",
      path: path.join(" > "),
      masterIds: [],
      createdAt: now,
      updatedAt: now
    };
    await game.societyTraining.storage.upsert("catalogue", entry);
    this.notice = `${item.name} was added. Assign it to one or more Masters below.`;
    ui.notifications.info(`${item.name} added to the Teacher-exclusive Catalogue.`);
    await this.render({ refreshStandard: false });
  }
}


class StudentTrainingDialog {
  constructor(master) {
    this.master = master;
    this.dialog = null;
    this.activeOption = null;
    this.dialogueText = "";
  }

  async renderHome() {
    const actor = game.actors.get(this.master.actorId);
    const portrait = actor?.img ?? this.master.portrait ?? "icons/svg/mystery-man.svg";
    const displayName = this.master.displayName ?? this.master.name ?? actor?.name ?? "Society Master";
    const society = this.master.society && this.master.society !== "Unassigned"
      ? this.master.society + " Society"
      : "Society Unassigned";
    const availability = this.master.availability === "Unavailable" ? "Unavailable" : "Available";
    const options = [
      ["sleights", "✦", "Train Abilities", "Sleights"],
      ["spells", "✧", "Practice Magic", "Spells"],
      ["attributes", "◇", "Hone Body", "Attributes"],
      ["mana", "❖", "Harness Mana", ""],
      ["feats", "⚔", "Train Physical Feats", ""],
      ["history", "▤", "Review History", ""],
      ["chat", "☼", "Just Chat", ""]
    ];
    const navigation = options.map(option => {
      const selected = this.activeOption === option[0];
      const subtitle = option[3] ? '<small>' + escapeHTML(option[3]) + '</small>' : "";
      return '<button type="button" class="st-master-option' + (selected ? ' selected' : '') + '" data-master-option="' + option[0] + '" aria-pressed="' + (selected ? 'true' : 'false') + '">' +
        '<span class="st-master-option-icon" aria-hidden="true">' + option[1] + '</span>' +
        '<span class="st-master-option-label"><strong>' + escapeHTML(option[2]) + '</strong>' + subtitle + '</span>' +
        '<span class="st-master-option-arrow" aria-hidden="true">›</span></button>';
    }).join("");
    const dialogue = this.dialogueText || "Well, ready to train? What would you like to work on today?";
    const content = '<div class="society-training-master-menu">' +
      '<aside class="st-master-navigation"><div class="st-master-menu-brand"><span>✧</span><div><strong>SOCIETY TRAINING</strong><small>Choose your path</small></div></div>' +
      '<nav class="st-master-option-list" aria-label="Training options">' + navigation + '</nav>' +
      '<div class="st-master-menu-footer">THE PATH OF A KEYBEARER</div></aside>' +
      '<section class="st-master-stage">' +
      '<div class="st-master-stage-glow"></div>' +
      '<img class="st-master-portrait" src="' + escapeHTML(portrait) + '" alt="' + escapeHTML(displayName) + '">' +
      '<header class="st-master-identity"><span class="st-master-eyebrow">YOUR SOCIETY MASTER</span><h2>' + escapeHTML(displayName) + '</h2>' +
      '<div class="st-master-status"><span>' + escapeHTML(society) + '</span><i class="st-availability-dot ' + (availability === "Available" ? 'available' : 'unavailable') + '"></i><span>' + escapeHTML(availability) + '</span></div></header>' +
      '<div class="st-master-dialogue-panel"><span class="st-dialogue-speaker">' + escapeHTML(displayName) + '</span><p>' + escapeHTML(dialogue) + '</p><span class="st-dialogue-caret" aria-hidden="true">◆</span></div>' +
      '</section></div>';

    this.showDialog("Master Training", content, 1020, 730, html => {
      const root = getHtmlRoot(html);
      root.querySelectorAll("[data-master-option]").forEach(button => {
        button.addEventListener("click", () => this.selectOption(button.dataset.masterOption));
      });
    });
  }

  async selectOption(option) {
    this.activeOption = option;
    if (option === "sleights") {
      this.dialogueText = "Let's work on your Sleights. Choose the level of technique you'd like to practice.";
      await this.renderSleightCategories();
      return;
    }
    const messages = {
      spells: "Magic takes patience and focus. We'll begin your spell training in a future lesson.",
      attributes: "A Keybearer's strength comes from more than the Keyblade. Attribute training is coming soon.",
      mana: "Mana is the heart of your magic. We'll explore its secrets in a future lesson.",
      feats: "There is always another move to master. Physical Feat training is coming soon.",
      history: "Your training journey deserves to be remembered. Your history will be available here in a future lesson.",
      chat: "Taking a moment to talk can be just as important as training. More conversations are coming soon."
    };
    this.dialogueText = messages[option] ?? "What would you like to work on today?";
    await this.renderHome();
  }

  async renderSleightCategories() {
    const actor = game.actors.get(this.master.actorId);
    const portrait = actor?.img ?? this.master.portrait ?? "icons/svg/mystery-man.svg";
    const content = '<div class="society-training-student">' +
      '<header class="st-student-header"><img src="' + escapeHTML(portrait) + '" alt="">' +
      '<div><span class="st-student-eyebrow">' + escapeHTML(this.master.society ?? "Society") + ' Society</span>' +
      '<h2>' + escapeHTML(this.master.displayName ?? this.master.name ?? "Society Master") + '</h2><p>What type of Sleight training would you like?</p></div></header>' +
      '<div class="st-student-category-list">' +
      '<button type="button" class="st-student-category st-category-basic" data-student-category="basic"><span class="st-category-icon">✦</span><span class="st-category-copy"><strong>Basic Sleights</strong><small>Techniques ready to be learned</small></span><span class="st-category-arrow">›</span></button>' +
      '<button type="button" class="st-student-category st-category-locked" data-student-category="advanced"><span class="st-locked-preview"><span>✧  ◇  ✦</span><span>ADVANCED</span></span><span class="st-category-copy"><strong>Advanced Sleights</strong><small>Unlocks as your journey continues</small></span><span class="st-lock-mark">✧</span></button>' +
      '<button type="button" class="st-student-category st-category-locked" data-student-category="ultimate"><span class="st-locked-preview st-locked-ultimate"><span>✦  ◇  ✧</span><span>ULTIMATE</span></span><span class="st-category-copy"><strong>Ultimate Sleights</strong><small>A power not yet within your reach</small></span><span class="st-lock-mark">✧</span></button>' +
      '</div><button type="button" class="st-student-back st-return-to-master">Return to Master</button><footer class="st-student-footer">SOCIETY TRAINING</footer></div>';

    this.showDialog("Sleight Training", content, 700, 690, html => {
      const root = getHtmlRoot(html);
      root.querySelectorAll("[data-student-category]").forEach(button => {
        button.addEventListener("click", () => {
          const category = button.dataset.studentCategory;
          if (category === "basic") this.renderBasicSleights();
          else this.renderMasterGuidance();
        });
      });
      root.querySelector(".st-return-to-master")?.addEventListener("click", () => this.renderHome());
    });
  }

  async renderMasterGuidance() {
    const actor = game.actors.get(this.master.actorId);
    const portrait = actor?.img ?? this.master.portrait ?? "icons/svg/mystery-man.svg";
    const content = '<div class="society-training-student st-student-dialogue">' +
      '<div class="st-dialogue-scene"><img src="' + escapeHTML(portrait) + '" alt=""><div class="st-dialogue-name">' + escapeHTML(this.master.displayName ?? this.master.name ?? "Master") + '</div></div>' +
      '<div class="st-dialogue-box"><span class="st-dialogue-caret">◆</span><p>Oh, I don\'t think you\'re quite ready for that. Let\'s start with something a little simpler, shall we?</p></div>' +
      '<button type="button" class="st-student-back">Continue</button></div>';
    this.showDialog(this.master.displayName ?? "Society Master", content, 620, 540, html => {
      getHtmlRoot(html).querySelector(".st-student-back")?.addEventListener("click", () => this.renderSleightCategories());
    });
  }

  async renderBasicSleights() {
    let scan;
    try {
      scan = await scanStandardCatalogue();
    } catch (error) {
      ui.notifications.error("Could not load the Sleight catalogue: " + error.message);
      return;
    }
    const catalogue = await game.societyTraining.storage.getCollection("catalogue");
    const standard = (scan.found ?? []).filter(entry => entry.path.split(" > ").includes("Basic Sleights"));
    const assignedSpecial = Object.values(catalogue)
      .filter(entry => entry.kind === "special" && entry.category === "Special Sleight" && (entry.masterIds ?? []).includes(this.master.id));
    const entries = [
      ...standard.map(entry => ({ ...entry, studentKind: "standard" })),
      ...assignedSpecial.map(entry => ({ ...entry, studentKind: "special" }))
    ].sort((a, b) => a.name.localeCompare(b.name));

    const rows = entries.length ? entries.map(entry =>
      '<button type="button" class="st-student-sleight" data-student-kind="' + entry.studentKind + '" data-student-id="' + escapeHTML(entry.studentKind === "standard" ? entry.uuid : entry.id) + '">' +
      '<img src="' + escapeHTML(entry.img ?? "icons/svg/book.svg") + '" alt=""><span><strong>' + escapeHTML(entry.name) + '</strong><small>' +
      (entry.studentKind === "special" ? "Master-taught Sleight" : "Basic Sleight") + '</small></span><span class="st-sleight-arrow">›</span></button>'
    ).join("") : '<p class="st-student-empty">There are no Basic Sleights available to learn from this Master yet.</p>';

    const content = '<div class="society-training-student st-student-list">' +
      '<div class="st-student-page-heading"><button type="button" class="st-student-back" aria-label="Back">‹</button><div><span>TRAINING CATALOGUE</span><h2>Basic Sleights</h2></div></div>' +
      '<p class="st-student-page-intro">Choose a technique to learn from ' + escapeHTML(this.master.displayName ?? this.master.name ?? "your Master") + '.</p>' +
      '<div class="st-student-sleight-list">' + rows + '</div></div>';
    this.showDialog("Basic Sleights", content, 720, 680, html => {
      const root = getHtmlRoot(html);
      root.querySelector(".st-student-back")?.addEventListener("click", () => this.renderSleightCategories());
      root.querySelectorAll(".st-student-sleight").forEach(button => {
        button.addEventListener("click", () => this.renderSleightDetail(button.dataset.studentKind, button.dataset.studentId));
      });
    });
  }

  async renderSleightDetail(kind, id) {
    let name = "Sleight";
    let img = "icons/svg/book.svg";
    let description = "";
    if (kind === "standard") {
      const item = await fromUuid(id);
      if (!item || item.documentName !== "Item") {
        ui.notifications.warn("That Sleight could not be found in the Compendium.");
        return;
      }
      name = item.name;
      img = item.img;
      description = item.system?.description?.value ?? item.system?.description ?? "";
    } else {
      const entry = await game.societyTraining.storage.getRecord("catalogue", id);
      if (!entry || entry.kind !== "special" || entry.category !== "Special Sleight" || !(entry.masterIds ?? []).includes(this.master.id)) {
        ui.notifications.warn("This Master is not assigned to teach that Special Sleight.");
        return;
      }
      name = entry.name;
      img = entry.img ?? img;
      description = entry.description ?? "";
    }
    const safeDescription = formatSleightDescription(description, name);
    const content = '<div class="society-training-student st-student-detail">' +
      '<div class="st-student-page-heading"><button type="button" class="st-student-back" aria-label="Back">‹</button><div><span>BASIC SLEIGHT</span><h2>' + escapeHTML(name) + '</h2></div></div>' +
      '<div class="st-sleight-detail-art"><img src="' + escapeHTML(img) + '" alt=""></div>' +
      '<div class="st-sleight-description">' + (safeDescription || "<p>No description has been added to this Sleight yet.</p>") + '</div></div>';
    this.showDialog(name, content, 740, 700, html => {
      getHtmlRoot(html).querySelector(".st-student-back")?.addEventListener("click", () => this.renderBasicSleights());
    });
  }

  showDialog(title, content, width, height, activate) {
    const data = {
      title: "Society Training — " + title,
      content,
      buttons: { close: { label: "Close" } },
      default: "close",
      render: activate
    };
    if (this.dialog) {
      this.dialog.data.content = content;
      this.dialog.data.render = activate;
      this.dialog.options.width = width;
      this.dialog.options.height = height;
      this.dialog.render(true);
    } else {
      this.dialog = new Dialog(data, { width, height, resizable: true });
      this.dialog.render(true);
      this.dialog.addEventListener?.("close", () => { this.dialog = null; });
    }
  }
}
Hooks.once("init", () => {
  console.log(`${MODULE_ID} | Initializing`);

  game.settings.register(MODULE_ID, "debug", {
    name: "Debug Logging", hint: "Enable additional diagnostic logging.",
    scope: "world", config: true, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "dataSchemaVersion", {
    name: "Data Schema Version", scope: "world", config: false,
    type: Number, default: STORAGE_VERSION
  });
  for (const name of COLLECTIONS) {
    game.settings.register(MODULE_ID, `data.${name}`, {
      name: `Society Training Data: ${name}`,
      scope: "world", config: false, type: Object, default: {}
    });
  }
  game.settings.register(MODULE_ID, "testingMode", {
    name: "Testing Mode", hint: "Reserved for the later safeguarded testing workflow.",
    scope: "world", config: false, type: Boolean, default: false
  });
});

Hooks.once("ready", () => {
  const storage = {
    collections: [...COLLECTIONS],
    version: STORAGE_VERSION,

    async getCollection(name) {
      assertCollection(name);
      const records = game.settings.get(MODULE_ID, `data.${name}`) ?? {};
      assertRecords(records, name);
      return cloneData(records);
    },

    async getRecord(name, id) {
      assertCollection(name);
      if (typeof id !== "string" || !id.trim()) throw new TypeError("Record ID must be a non-empty string.");
      const records = await this.getCollection(name);
      return records[id] === undefined ? null : cloneData(records[id]);
    },

    async replaceCollection(name, records) {
      assertCollection(name);
      assertRecords(records, name);
      return queueMutation(name, async () => {
        const safe = cloneData(records);
        await game.settings.set(MODULE_ID, `data.${name}`, safe);
        return cloneData(safe);
      });
    },

    async upsert(name, record) {
      assertCollection(name);
      if (!record || typeof record !== "object" || Array.isArray(record)) throw new TypeError("Record must be an object.");
      if (typeof record.id !== "string" || !record.id.trim()) throw new TypeError("Record must contain a non-empty string id.");
      return queueMutation(name, async () => {
        const records = await this.getCollection(name);
        records[record.id] = cloneData(record);
        await game.settings.set(MODULE_ID, `data.${name}`, records);
        return cloneData(records[record.id]);
      });
    },

    async remove(name, id) {
      assertCollection(name);
      if (typeof id !== "string" || !id.trim()) throw new TypeError("Record ID must be a non-empty string.");
      return queueMutation(name, async () => {
        const records = await this.getCollection(name);
        if (!Object.prototype.hasOwnProperty.call(records, id)) return false;
        delete records[id];
        await game.settings.set(MODULE_ID, `data.${name}`, records);
        return true;
      });
    }
  };

  const manager = new MasterManagementDialog();
  const catalogueManager = new TeachingCatalogueDialog();
  const studentDialogs = new Map();
  game.societyTraining = {
    version: game.modules.get(MODULE_ID)?.version ?? "unknown",
    storage,
    openMasterManagement() {
      if (!game.user?.isGM) {
        ui.notifications.warn("Only the GM can manage Society Masters.");
        return;
      }
      manager.render();
    },
    openTeachingCatalogue() {
      if (!game.user?.isGM) {
        ui.notifications.warn("Only the GM can manage the Teaching Catalogue.");
        return;
      }
      catalogueManager.render();
    },
    async openStudentMenu(masterId) {
      const master = await storage.getRecord("masters", masterId);
      if (!master || master.archived) {
        ui.notifications.warn("That Society Master is not currently registered.");
        return;
      }
      let dialog = studentDialogs.get(masterId);
      if (!dialog) {
        dialog = new StudentTrainingDialog(master);
        studentDialogs.set(masterId, dialog);
      } else {
        dialog.master = master;
      }
      dialog.renderHome();
    },
    get isGM() { return game.user?.isGM ?? false; },
    log(message, data = undefined) {
      if (!game.settings.get(MODULE_ID, "debug")) return;
      if (data === undefined) console.log(`${MODULE_ID} | ${message}`);
      else console.log(`${MODULE_ID} | ${message}`, data);
    }
  };
  // Add a GM-only shortcut to the sidebar tab rail. It is inserted immediately
  // after Settings, keeping it before Foundry's sidebar collapse control.
  const installMasterManagementSidebarButton = () => {
    if (!game.user?.isGM) return false;
    const sidebar = ui.sidebar?.element ?? document.querySelector("#sidebar");
    if (!sidebar) return false;
    if (sidebar.querySelector("#st-master-management-sidebar-button")) return true;

    const settingsButton = sidebar.querySelector('[data-tab="settings"]');
    if (!settingsButton?.parentElement) return false;

    const button = document.createElement("button");
    button.type = "button";
    button.id = "st-master-management-sidebar-button";
    button.className = `${settingsButton.className} st-sidebar-management-button`;
    button.setAttribute("data-tooltip", "Society Training — Master Management");
    button.setAttribute("aria-label", "Society Training — Master Management");
    button.title = "Society Training — Master Management";
    button.innerHTML = '<i class="fas fa-graduation-cap" aria-hidden="true"></i>';
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      game.societyTraining.openMasterManagement();
    });

    settingsButton.insertAdjacentElement("afterend", button);
    return true;
  };

  // The V14 sidebar may render or replace its tab rail after the module is ready.
  // Observe only the sidebar subtree, not the whole game document.
  const watchSidebar = () => {
    const sidebar = ui.sidebar?.element ?? document.querySelector("#sidebar");
    if (!sidebar) return false;
    installMasterManagementSidebarButton();
    const observer = new MutationObserver(() => installMasterManagementSidebarButton());
    observer.observe(sidebar, { childList: true, subtree: true });
    return true;
  };

  if (!watchSidebar()) {
    const sidebarWaiter = new MutationObserver(() => {
      if (watchSidebar()) sidebarWaiter.disconnect();
    });
    sidebarWaiter.observe(document.body, { childList: true, subtree: true });
  }

  Hooks.on("renderTokenHUD", async (app, html) => {
    // Foundry V14 passes a native HTMLFormElement here; older/jQuery-style
    // hook payloads expose the root at index 0. Normalize both safely.
    const root = html instanceof HTMLElement ? html : (html?.[0] ?? html);
    const token = app.object;
    const actor = token?.actor ?? token?.document?.actor;
    if (!actor || !game.societyTraining?.storage) return;
    const masters = await storage.getCollection("masters");
    const master = Object.values(masters).find(record => record.actorId === actor.id && !record.archived);
    if (!master) return;

    const host = root.querySelector(".col.right") ?? root.querySelector(".col") ?? root;
    if (!host || host.querySelector(".st-training-hud-button")) return;
    const button = document.createElement("div");
    button.className = "control-icon st-training-hud-button";
    button.setAttribute("role", "button");
    button.setAttribute("tabindex", "0");
    button.setAttribute("data-tooltip", "Open Society Training");
    button.setAttribute("aria-label", "Open Society Training");
    button.innerHTML = '<i class="fas fa-graduation-cap"></i>';
    const open = event => {
      event.preventDefault();
      event.stopPropagation();
      game.societyTraining.openStudentMenu(master.id);
    };
    button.addEventListener("click", open);
    button.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") open(event);
    });
    host.appendChild(button);
  });

  console.log(`${MODULE_ID} | Ready`);
});
