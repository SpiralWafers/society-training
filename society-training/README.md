# Society Training v0.6.0

Foundry VTT v14 module. Built on the tested v0.5.1 source.

## Retained from v0.5.1
- GM-only Master Management and NPC registration.
- Master display name, Society, and Available/Unavailable profile editing.
- Persistent world storage.
- Standard Compendium discovery with session caching and manual refresh.
- Teacher-exclusive Special Sleights and Special Spells, assigned manually to selected Masters.

## Student Training Menu (v0.6.0)
- Registered Master NPC tokens receive a **Training** control in the Token HUD.
- Selecting the HUD control opens a Kingdom Hearts-inspired student menu.
- Basic Sleights lists standard Basic Sleights and Special Sleights assigned to that Master.
- Selecting a Sleight opens its Compendium description.
- Advanced Sleights and Ultimate Sleights remain visible but their preview artwork/text is genuinely blurred.
- Selecting either locked tier displays the Master dialogue: “Oh, I don't think you're quite ready for that. Let's start with something a little simpler, shall we?”
- Special Sleights remain exclusive to the Masters selected in the GM Teaching Catalogue.

## Scope note
This release adds the student-facing menu and navigation only. Training checks, prerequisites, timers, downtime, progress tracking, and rewards are not implemented in this milestone.

## GM controls
As GM, run in the browser console:

```js
game.societyTraining.openMasterManagement();
game.societyTraining.openTeachingCatalogue();
```

For troubleshooting or controlled testing, the student menu can also be opened from the console using the registered Master's record ID:

```js
game.societyTraining.openStudentMenu("MASTER_RECORD_ID");
```
