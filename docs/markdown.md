# Notes Markdown

The notes editor's **Markdown view** shows your notes as Markdown and lets you edit them there. The Markdown and the
visual editor hold exactly the same document: switching back and forth never loses anything. Markdown export uses the
same format, and an exported file can be pasted back into the Markdown view: its YAML front matter (`---` … `---` at the
very top) and the `# Title` line under it are not part of the notes and are ignored, without a warning. (The notes
themselves have no level-1 headings, so a `# …` line at the very start is always read as such a title.)

The format is ordinary [CommonMark](https://commonmark.org) with the GitHub additions (tables, task lists,
strikethrough, footnotes). Things Markdown has no syntax for (highlights, underline, page chips, quotes from the paper,
figures, findings, comments) use a few small extensions, described below.

## Syntax

### Text

| Feature        | Markdown                       | Notes                                                                       |
| -------------- | ------------------------------ | --------------------------------------------------------------------------- |
| Bold           | `**bold**`                     |                                                                             |
| Italic         | `*italic*` or `_italic_`       | `_` is used next to bold, e.g. `**_both_**`.                                |
| Underline      | `++underlined++`               |                                                                             |
| Strikethrough  | `~~struck~~`                   | Exactly two tildes; a single `~` (as in `~5 µM`) is just text.              |
| Highlight      | `==highlighted==`              |                                                                             |
| Inline code    | `` `code` ``                   | `:code[…]` is an alternative where a code span can't be used (rare).        |
| Link           | `[text](https://example.com)`  | `<…>` around addresses with spaces. Links can't have titles.                |
| Line break     | `\` at the end of a line       | `:br` where a line can't end: headings, table cells, captions.              |
| Page chip      | `:page[4]`                     | The "p. 4" reference to a page of the paper.                                |
| Footnote       | `text[^1]` … `[^1]: The note`  | Definitions go at the end. `[^1]: :page[3] The note` gives the note a page. |
| Comment anchor | `:comment[anchored text]{#id}` | Marks text a comment thread is attached to. The id links it to the thread.  |

### Blocks

| Feature          | Markdown                                                         | Notes                                                                                        |
| ---------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Section heading  | `## Methods`                                                     | Level-2 headings are the sections of the outline. `#` is read as `##`.                       |
| Subheading       | `### Groups`                                                     | `####` and deeper are read as `###`.                                                         |
| Paragraph        | Text separated by a blank line                                   | Lines wrapped inside a paragraph join with a space.                                          |
| Empty line       | `::empty`                                                        | An empty paragraph you left in the document on purpose.                                      |
| Bulleted list    | `- item`                                                         | Indent by two spaces to nest. A list directly after another starts with `*` instead.         |
| Numbered list    | `1. item`                                                        | Starts at the first number. A list directly after another uses `1)`.                         |
| Checklist        | `- [ ] to do` / `- [x] done`                                     | Checklists can't be numbered.                                                                |
| Block quote      | `> quoted text`                                                  |                                                                                              |
| Code block       | ` ```python ` … ` ``` `                                          | The fence grows (` ```` `) if the code itself contains ` ``` `.                              |
| Divider          | `---`                                                            |                                                                                              |
| Table            | GitHub table (`\| a \| b \|` / `\| --- \| --- \|`)               | The first row is the header row. See below for tables a GitHub table can't express.          |
| Quote from paper | `:::quote{page=4 section="Results"}` … `:::`                     | One paragraph. `highlight=…` links it to a saved highlight.                                  |
| Figure           | `::figure[Caption]{#fig_1 figure=<id> page=7 width=half}`        | `figure` is the image in the paper's Figures; `width` is `full` (default), `wide` or `half`. |
| Finding          | `:::finding[Title]{#fnd_1 label=F1 figures="<id> <id>"}` … `:::` | The summary is one paragraph. `figures` lists linked figures.                                |

### Examples

<!-- prettier-ignore -->
```markdown
## Key findings

:::finding[12 new regulators]{#fnd_4c1e2a90b3 label=F1 figures=8f0c6e55-0d0b-4f6e-9d43-2a1e5b7c9d10}
Knockout of 12 candidate genes cut Parkin recruitment by **>50%** after CCCP.
:::

:::quote{page=2 section=Introduction}
Although PINK1 accumulation is the first committed step of mitophagy, the factors that license its stabilization
remain largely unknown.
:::

::figure[Parkin recruitment after CCCP. My read: genes 1–4 carry most of the effect.]{#fig_5f67bef3ba figure=8f0c6e55-0d0b-4f6e-9d43-2a1e5b7c9d10 page=7}

- [x] Compare with Patel 2022
- [ ] Check how much endogenous Parkin HeLa cells have[^1]

[^1]: :page[3] HeLa cells express almost no Parkin, so the authors overexpress YFP-Parkin
```

### Tables a GitHub table can't express

Tables with merged cells, no header row, or cells holding more than one line of text (lists, several paragraphs) are
written as a `:::table` block. `::tr` starts a row; each cell is `::td[text]` (or `::th[text]` for a header cell), or a
`:::td` … `:::` block for richer content. `colspan` and `rowspan` merge cells:

<!-- prettier-ignore -->
```markdown
::::table
::tr
::th[Group]{colspan=2}
::tr
::td[Control]
:::td
- DMSO, 3 h
- PINK1-GFP (FACS)
:::
::::
```

A block that contains other `:::` blocks uses one more colon on its fences, so the inner `:::` can't close it.

## Writing literal characters

Characters that would otherwise start Markdown syntax are written with a backslash: `\*`, `\_`, `` \` ``, `\[`, `\]`,
`\{`, `\\`, `\<` (where it could start an automatic link such as `<name@host>`), and at the start of a line `\#`,
`\>`, `\-`, `1\.`. A `:` right before `page`, `br`, `comment` or `code` is written `\:` so it isn't read as a page chip
or break. Spaces at the very start or end of a line, which Markdown would drop, are written as `&#32;`. When formatting
starts or ends next to punctuation in a way plain Markdown can't express, the neighbouring character is written as a
character reference (for example `**"x"**&#98;`).

You don't need to write any of this by hand: switching from the visual editor produces it for you.

## What's kept from the previous version

Ids that would clutter the text aren't written in the Markdown. When the Markdown view is turned back into the
document, they are restored from the document as it was before:

- **Headings** keep their id (used by the outline and for section reordering), matched by level, text and order. A
  heading you renamed keeps its id if it stays in the same place among the other headings; a heading you moved is found
  by its text.
- The **generated sections** (Paper details, Tags) stay generated only while their heading keeps that title (any
  capitalisation or spacing). A heading you write or rename is never turned into a generated section, however it lines
  up with the old ones.
- **Footnotes** keep their id, matched by text, page and order.

While you type in the Markdown view, identity comes from the last complete version and from the notes as they were when
you opened the view, so a half-typed block that briefly swallows the rest of the notes can't take ids or generated
sections away.

Findings and figures write their ids (`#fnd_…`, `#fig_…`) explicitly, because findings are tracked across the app. A
finding or figure you type without an id keeps the same id from one edit to the next (matched by title and summary, or
by image and caption); if two findings carry the same id, the one that matches the original keeps it. New headings,
findings and figures get fresh ids. Finding **labels** are numbered automatically, `F1`, `F2`, … in document order
(findings inside quotes, lists or table cells included), exactly as in the visual editor; whatever `label=` says is
replaced.

## Unfinished blocks

A ` ``` ` code block or a `:::` block that isn't closed yet takes in everything after its first line. While the
text ends inside such a block, the Markdown view shows "Not applied yet: …" and your notes keep the last complete
version: nothing is saved from the unfinished text until you close the block. If you switch back to the visual editor,
press Done or go back to the entry before closing it, the editor asks whether to keep editing or to go on with the last
complete version.

## When something can't be read

Nothing you type is ever thrown away. Markdown the notes don't support is kept as plain text, and the Markdown view
shows a short warning, for example:

- unknown blocks (`::name`, `:::name`) and unknown inline directives with a label (`:name[…]`) — a bare `:name`, as in
  `10:30`, is ordinary text;
- `# ` and `#### ` headings (turned into `##` / `###`), images (kept as links), raw HTML (kept as text);
- a `:page[…]` that isn't a whole number from 1 to 100000, a `:comment[…]` without an id, a figure `width` other than
  full/wide/half;
- a finding or quote with more than one paragraph (joined), formatting inside footnotes, captions or finding titles
  (removed, the text stays), footnote or link definitions nothing refers to, or defined twice (kept as text);
- a footnote referenced more than once (`a[^1] … b[^1]`): each reference becomes its own footnote with the same text,
  so editing one later won't change the others;
- a title on a link definition (`[r]: https://… "Title"`), which is dropped like titles on inline links.

A few things the notes can't store are dropped with a warning instead, so the notes can always be saved: links other than
http, https, mailto or relative ones (the link text stays), ids other than letters, digits, `-` and `_`, code-block
languages longer than 50 characters (shortened), numbered lists starting above 1,000,000 and cells spanning more than
1,000 rows or columns (set to the limit).

Text over the notes' length limits (a footnote over 5,000 characters, a figure caption over 2,000, a finding title over 500) isn't shortened: the editor shows "Can't save: …" with the reason instead of saving, and keeps your changes on this
device until you shorten it.
