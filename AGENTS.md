# Repository guidelines

- Never use emojis as icons; use the project's icon library instead.

- NEVER add tests. You can still test your changes but never add test files

- The owner authorizes implementation and deployment-impacting work without asking for permission about downtime or disruption.

## Overlay layering rule

All modals, native dialogs, drawers, floating panels and overlay controls must use the category tokens in `web/src/constants/layers.js` (mirrored by the `--layer-*` variables in `web/src/index.css`). Never pass an arbitrary numeric `zIndex` or add ad-hoc overlay `z-*` values.

| Category | `layer` prop / key | z-index | Use for |
|---|---|---:|---|
| Layout | `layout` | 100 | Sidebar, sticky topbar and persistent app chrome |
| Drawer / floating panel | `drawer` | 200 | Mobile navigation, reader panels, share drawers, assistant and touch helpers |
| Modal | `modal` | 300 | Standard forms, settings, viewers and native dialogs |
| Nested modal | `nestedModal` | 400 | A modal opened from inside another modal or drawer |
| Confirmation | `confirmation` | 500 | Destructive or explicit confirmation dialogs, including `ConfirmationModal` and confirmation `LibraryDialog`s |
| Overlay control | `overlay` | 600 | Select lists, menus, tooltips, autocomplete and reference pickers |
| Notification | `notification` | 700 | Toasts and confetti |

Rules for new work:

- Use `<Modal layer="...">` or `<LibraryDialog layer="...">`; omit `layer` for the standard `modal` category. `ConfirmationModal` defaults to `confirmation`.
- A modal opened from within a modal must specify `layer="nestedModal"`. Confirmation dialogs always use `confirmation`.
- Use `getLayerZIndex(category)` or the `--layer-*` CSS variables instead of literal values. Overlay controls must be above the modal or drawer that owns them.
- Native `<dialog>` elements are placed in the browser top layer by `showModal()`. Set their category z-index as well, and portal nested menus/tooltips into the active `dialog[open]` rather than `document.body` so they remain above the dialog.
- Within one category, later-mounted portals appear above earlier ones; use category nesting instead of inventing intermediate z-index values.
- Layout/sidebar z-index must always remain below drawers, modals, confirmations and notifications. Do not raise a layout element to fix an overlap; assign the overlay the correct category.
