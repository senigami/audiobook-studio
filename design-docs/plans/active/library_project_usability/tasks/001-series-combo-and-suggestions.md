# Task 001 - Series combo box and suggestions

Status: built (verified 2026-12-24, #197): the series input offers existing library series through `<datalist id="project-series-suggestions">` on create and edit (`frontend/src/pages/ProjectLibrary/ProjectLibraryPage.tsx:223,431`), freeform entry stays, and the position field suggests the next number (`:232`).

- Replace the project-create series text input with a combo box.
- Show existing library series as typeahead suggestions.
- Keep freeform entry enabled for new series names.
- Surface the next series number when an existing series already has numbered entries.

