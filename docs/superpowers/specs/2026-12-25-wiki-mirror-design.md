# Wiki mirror (design)

Requirement added to issue #6 by the owner on 2026-12-25: all documents are also synced to the
GitHub wiki, mirroring the content and the folder structure. The owner approved this design the
same day. Items marked *(my call)* were not decided by the owner.

## Intent

People can read the documents in the wiki without browsing the code, and the wiki never falls
behind the repository.

## What it does

- When a document changes on `main`, a GitHub workflow rebuilds the wiki. It can also be started by
  hand.
- `README.md` becomes the wiki's `Home`. Everything in `docs/` is copied to the same path: guides,
  dated plans and designs, pictures and the picture licence. Files for AI tools (`AGENTS.md`,
  `CLAUDE.md`, `.github/copilot-instructions.md`) are left out.
- The sidebar shows the folders as a tree, with `docs/superpowers` folded away.
- The repository is the source. A sync replaces every wiki file, so edits made in the wiki are lost.
  Each page ends with a note that says so and links to the original. The note is part of the page
  because a wiki has only one shared footer.
- The normal unit tests fail when a document has a link that would not work in the wiki.

## Limits

- GitHub shows a wiki page at `/wiki/<name>`, without its folder. Folders exist in the wiki's files and
  sidebar only. Documents that share a file name, such as the English and Vietnamese guide chapters,
  get their folder's name added: `/wiki/01-welcome-en` *(my call, 2026-12-25)*.
- The user guide's chapters hold codes such as `{ui:startStage}` that its PDFs replace with the app's
  names, keys and pictures. The wiki shows them replaced too *(my call, 2026-12-25)*.
- Links are written as full addresses, the form GitHub documents for wikis. Documents link to wiki
  pages, pictures to the wiki's own copy, and everything else to the file on `main`.
- The wiki needs one page made by hand before anything can be pushed to it. Done on 2026-12-25.

## Approaches

1. **Workflow on `main` (picked).** Always current, and nothing reaches the wiki without review.
2. **A script run by hand.** Simpler, but the wiki falls behind when it is forgotten.
3. **Write in the wiki, copy to the repository.** Skips pull request review.

## Not included

Translating documents, changing their text for the wiki, or accepting edits made in the wiki.

## Left to the builder

File names, sidebar wording, and how the workflow signs in *(my call: the workflow's own token, so no
secret is stored)*.
