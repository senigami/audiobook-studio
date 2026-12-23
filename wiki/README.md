# Wiki source

This folder holds the source pages for the project's GitHub Wiki. Preview them here before publishing.

## Preview

**VS Code:** open this folder, open any page (such as `Home.md`), and press `Cmd+Shift+V` (Mac) or `Ctrl+Shift+V` (Windows). Wiki links like `[[Concepts]]` only resolve on GitHub.

**A quick local server:**

```bash
cd wiki
python3 -m http.server 8888
```

Then open `http://localhost:8888`. This shows raw Markdown; use a Markdown viewer for rendered pages.

## Publish to the GitHub Wiki

1. Open the repository on GitHub and click **Wiki**. If it's empty, create any page first.
2. Clone the wiki repository (its URL ends in `.wiki.git`).
3. Copy every file from this folder into the clone.
4. Commit and push.

---

[[Home]]
