# Society Training v0.5.1

Foundry VTT v14 module. Built directly on the tested v0.4.0 source.

## Retained from v0.4.0
- GM-only Master Management and NPC registration.
- Master display name, Society, and Available/Unavailable profile editing.
- Persistent world storage and the v0.4.0 data collections.
- Existing Master Management layout and behavior.

## Teaching Catalogue (v0.5.0)
- Opens from the Master Management window using **Teaching Catalogue** or with `game.societyTraining.openTeachingCatalogue()`.
- Standard Sleights and Spells are intended to be shared automatically with every registered Master.
- The standard catalogue is scanned once per Foundry session and cached in memory, so reopening the Teaching Catalogue reuses the results. The **Refresh Compendiums** control forces a fresh scan to detect newly added standard content. Discovery uses Compendium index metadata rather than fetching every Item document.
- Teacher-exclusive content can be dragged from a Compendium into the drop zone only when its path contains `(T) Special Magic` or `(T) Special Sleights`.
- Special entries are stored in the existing world-persistent `catalogue` collection and can be assigned to multiple registered Masters.
- Removing a Special entry from the catalogue does not delete its source Compendium Item.

## Source folders supplied for this world
- Special Magic: `Kingdom Hearts Compendium > Spells > Magic > (T) Special Magic`
- Special Sleights: `Kingdom Hearts Compendium > Sleights > Sleight Commands > (T) Special Sleights`

## Important testing note
The standard scanner relies on Foundry exposing folder metadata for Compendium Items. Verify the scan results in the user's world before relying on automatic discovery. The drag-and-drop workflow also requires testing with actual Compendium Items from the two teacher-exclusive folders.

## Open the windows
As GM, run in the browser console:

```js
game.societyTraining.openMasterManagement();
game.societyTraining.openTeachingCatalogue();
```

## Not yet implemented
Student-facing KH3 menus and dialogue, student workflows, training mechanics, prerequisites, automatic rewards, and the remaining Master Specification features.
