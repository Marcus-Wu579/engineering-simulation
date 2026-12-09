# Handoff workbench Implementation Plan

> **For agentic workers:** Use executing-plans for inline implementation. No git repository exists in this directory, so track completed work here rather than creating commits.

**Goal:** Deliver evidence-based equipment references, a clickable frontend handoff sketch, asset index and a usable handoff package for four teammates.
**Architecture:** Add a separate Vite entry and small Three.js specification viewer. Reuse the fixed source catalog; never import the old random-case generator or scene defaults. Keep workflow descriptions and evidence data separate from UI rendering.
**Tech Stack:** Existing Three.js and Vite, Node built-in tests, bundled Playwright, Python for source collection and handoff artifacts.
**Spec:** ../../全流程页面交接设计.md

## Global Constraints
- No invented physical values or shipment distribution. Unknown inputs remain null.
- No claimed solver, physics, scanning or actual placement execution.
- Preserve existing entry. All new runtime dependencies already installed.
- Browser coordinates: X length, Z width, Y height; one unit one metre for the specification viewer.

## Review Focus
- Packaging capacity accidentally becoming actual mass.
- Inner/outer dimensions unknown but rendered as verified.
- A workflow preview exported as an executed event or real inventory.
- Manufacturer configuration ranges collapsed into a selected device.
- Narrow-screen controls or WebGL failure preventing access to evidence.

## Tasks
- [x] 1. Collect three official equipment sources; retain version, conditions and CAD source. Create data, asset index and blank instance/interface templates.
- [x] 2. Write failing tests for geometry eligibility, metadata export and data-state separation. Implement handoff data and UI; add a second build entry. Run the complete suite and build.
- [x] 3. Test browser interactions and desktop/mobile in one pass, fix observed defects in one batch, confirm, collect screenshots and export handoff package. Independent final review uses the written spec and changed files.

## Execution record
- Directory has no git metadata. Original scene entry and configuration will be retained.
- User has already chosen the scope and asked to continue; use the existing layout and confirmed glass preference without restarting design discovery.

- Task 1: Collected SICK Eco, Dorner2200 and VGP20 official specifications with limits; preserved VGP20 STEP, SHA256 and source URL. New catalogs preserve unknown loaded mass.
- Task 2: First three tests RED then GREEN; added reference-design isolation test RED then GREEN. Suite 11/11 and build passed.
- User steering: Add dimensioned engineering reference and real factory/logistics pain points. Added 5 primary sources, 6 evidence-to-task mappings, and 8 concrete reference selections. Full-site and integration validation remain false.
- Ruling: Use IRB460/VGP20 as modeling references and keep the pallet optional — available published dimensions support asset preparation; integration and whole-warehouse coverage remain unverified — changing devices later may require model replacement.
- Ruling: Use deterministic dimensions for the engineering board and retain generated image only as a styling reference — image generation cannot certify dimensions — no photoreal scene delivered at this stage.
- Browser first pass found an ambiguous QA table locator after adding a table; narrowed it to the handoff section. Observed no runtime error before this QA failure.
- Fixed record-filter selection clearing and guarded delayed geometry rendering; disabled the continuous hidden rendering loop. Final browser confirmation pending.
- Browser confirmation passed on 1536×1050 and 390×844: engineering page, 8 selections, 6 pain points, all six handoffs, four exception previews, modal, 22/9 records, Three.js external envelopes, filtering clears stale selection, equipment conditions and export nulls. No page errors or horizontal page overflow. Screenshots reviewed.
- Final review: fresh-context reviewer found no Critical/Important issues. Retained explicit limits on robot/gripper integration and whole-warehouse handoff. Build has only the existing shared Three.js size warning.
- Final DOCX: four pages rendered and visually checked. Removed inherited title border. No lost text, clipped tables or extra pages.

- Packaged-build smoke passed independently: default index redirects to handoff, engineering SVG loads, intentionally delayed viewer import cannot overwrite a later unknown-size record, WebGL preview and research export work. Archive integrity verified; rejected garden visual excluded. Task complete.
