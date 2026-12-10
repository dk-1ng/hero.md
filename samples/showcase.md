---
title: hero.md showcase
description: This front matter block is hidden from the text.
tags: [sample, reader]
---

# hero.md showcase

This document exercises every feature the reader supports. Open it in both themes and
check each section. The YAML block above this heading is front matter and must not
appear.

## Text

Plain paragraphs, **bold**, *italic*, ***both***, ~~strikethrough~~ and `inline code`.
A hard line break follows this line.  
This is the next line.

> A block quote, with a second line
> and some *emphasis* inside it.
>
> > A nested quote.

---

## Lists

- An unordered item
  - A nested item
  - Another nested item
- A second item

1. First
2. Second
   1. Second, part one
   2. Second, part two

Task lists show their boxes, but they cannot be clicked:

- [x] Render Markdown
- [x] Highlight code
- [ ] Edit documents (planned for a later version)

## Table

| Feature        | Status  | Notes                    |
| -------------- | :-----: | ------------------------ |
| Tables         |  done   | Aligned columns          |
| Math           |  done   | KaTeX, loaded on demand  |
| Mermaid        |  done   | Follows the active theme |

## Links

- Anchor to a heading in this document: [jump to the math section](#math)
- External link, opens in the default browser: [Markdown guide](https://commonmark.org/)
- Plain URL, turned into a link: https://example.com
- Mail link: [write to someone](mailto:someone@example.com)
- Another local Markdown file, with an anchor: [linked document, second section](linked.md#second-section)
- A local file of a safe kind, opens in its default program: [sample data](data.csv)
- A local file of another kind, shown in Explorer and never run: [sample picture source](image.svg)
- A link that is blocked and does nothing (a network path): [shared notes](//server/share/notes.md)

## Images

A relative image, next to this file:

![A small sample picture](image.svg)

A remote image:

![A remote sample picture](https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png)

## Footnotes

Footnotes appear at the end of the document.[^first] They can be referenced more than
once.[^second]

[^first]: The first footnote, with a short text.
[^second]: The second footnote.

## Code

Highlighted code, in the colors of the active theme. Hover a block to copy it.

```ts
interface User {
  id: number;
  name: string;
}

export function greet(user: User): string {
  return `Hello, ${user.name}!`;
}
```

```rust
fn main() {
    let words = vec!["read", "only"];
    println!("{}", words.join(" "));
}
```

```json
{ "name": "hero.md", "version": "0.1.0", "private": true }
```

```powershell
Get-ChildItem -Filter *.md | ForEach-Object { $_.Name }
```

A language that is not known stays plain text:

```xyzzy
nothing here is highlighted
```

A block without a language:

```
plain text, as written
```

Code that looks like HTML is shown as text and never runs:

```html
<img src="x" onerror="alert('never runs')">
<script>alert('never runs')</script>
```

## Math

Inline math sits in the text: $E = mc^2$ and $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$.
Ordinary dollar signs are not math: a coffee costs $5 and a sandwich $10.

Block math:

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

Delimiters in code are not math: `$a^2$`.

## Diagrams

```mermaid
flowchart LR
  A[Open file] --> B{Markdown?}
  B -- yes --> C[Render]
  B -- no --> D[Show an error]
  C --> E[Read]
```

```mermaid
sequenceDiagram
  participant You
  participant Reader
  You->>Reader: Open a document
  Reader-->>You: Rendered text
```

## Embedded HTML

Raw HTML is allowed and sanitized.

<details>
<summary>A details block</summary>

It can hold **Markdown**, a list and code:

- one
- two

</details>

<p align="center"><kbd>Ctrl</kbd> + <kbd>F</kbd> searches the document. H<sub>2</sub>O and x<sup>2</sup>.</p>

Scripts, styles and forms are removed; this line stays:
<script>alert('never runs')</script>
<span style="color: red">no inline style survives</span>

## Second heading level

### A third level

#### A fourth level

##### A fifth level

###### A sixth level

The headings above fill the outline in the sidebar.
