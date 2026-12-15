// Book Studio — KDP interior template (Phase A0 spike). Content and geometry come from cfg.json, written by
// scripts/bookStudioSpike.ts from kdpSpecs.ts, so nothing here hard-codes a KDP number.
// Features exercised: mirrored margins (inside = gutter), bleed-aware text block, running heads (chapter on verso,
// book title on recto, none on openers), folio, chapter openers on recto, drop cap, callout box, TOC, full-bleed art
// page, widow/orphan costs, hyphenation, justified Georgian + Latin text, embedded fonts only (--ignore-system-fonts).
#let cfg = json("cfg.json")
#let ka = cfg.lang == "ka"
#let bleed = cfg.bleedIn            // 0 when the interior has no bleed
#let outer = cfg.outerMarginIn * 1in
#let body-fonts = if ka { ("Literata", "Noto Serif Georgian") } else { ("Literata", "Noto Serif Georgian") }
#let head-fonts = ("FiraGO",)
#let ink = rgb("#1d1d22")
#let accent = rgb("#5b3fa0")

#set document(title: cfg.title, author: "Book Studio fixture")
#set text(font: body-fonts, size: 10.5pt, lang: cfg.lang, fill: ink,
  hyphenate: if ka { false } else { true },
  costs: (hyphenation: 100%, runt: 100%, widow: 200%, orphan: 200%))
// Book-style paragraphs: no extra gap, but `spacing` must equal `leading`. Typst uses `spacing` (not `leading`) between
// paragraphs and text boxes end at the baseline, so spacing: 0pt makes the descenders of one paragraph's last line
// collide with the next paragraph's first line (found in the A0 visual check).
#let leading = if ka { 0.78em } else { 0.62em }
#set par(justify: true, leading: leading, spacing: leading, first-line-indent: (amount: 1.2em, all: false))

#set page(
  width: cfg.pageWidthIn * 1in,
  height: cfg.pageHeightIn * 1in,
  // The text block must sit the same distance from the TRIM edge on every page: the bled edges add `bleed` to the
  // outside/top/bottom margins, the gutter side never bleeds.
  margin: (inside: cfg.gutterIn * 1in, outside: outer + bleed * 1in, top: outer + bleed * 1in, bottom: outer + bleed * 1in + 0.1in),
  header-ascent: 0.3in,
  footer-descent: 0.15in,
  header: context {
    let pg = here().page()
    let openers = query(heading.where(level: 1)).filter(h => h.location().page() == pg)
    if openers.len() > 0 { return }
    let ch = query(heading.where(level: 1).before(here()))
    set text(font: head-fonts, size: 8pt, fill: rgb("#6b6b78"), tracking: 0.04em)
    if ch.len() == 0 { return }
    if calc.odd(pg) { align(right, upper(cfg.title)) } else { align(left, ch.last().body) }
  },
  footer: context {
    set text(font: head-fonts, size: 8.5pt, fill: rgb("#6b6b78"))
    let pg = here().page()
    align(if calc.odd(pg) { right } else { left }, str(pg))
  },
)

// ---- headings -------------------------------------------------------------------------------------------------
#show heading.where(level: 1): it => {
  pagebreak(to: "odd", weak: true)
  v(1.2in)
  set text(font: head-fonts, weight: "bold", size: 22pt, fill: accent)
  set par(justify: false, leading: 0.3em)
  block(below: 0.5in, it.body)
}
#show heading.where(level: 2): it => {
  set text(font: head-fonts, weight: "bold", size: 12pt)
  block(above: 1.2em, below: 0.6em, sticky: true, it.body)
}

// ---- building blocks -------------------------------------------------------------------------------------------
#let dropcap(body) = {
  let s = body.clusters()
  grid(columns: (auto, 1fr), column-gutter: 0.35em,
    text(font: head-fonts, weight: "bold", size: 34pt, fill: accent, s.first()),
    par(first-line-indent: 0pt, s.slice(1).join()))
}
#let callout(title, body) = block(width: 100%, inset: 9pt, radius: 3pt, fill: rgb("#f1eefb"), stroke: (left: 2.5pt + accent), breakable: false, above: 1em, below: 1em)[
  #set par(first-line-indent: 0pt, justify: false)
  #text(font: head-fonts, weight: "bold", size: 9pt, fill: accent)[#title] \
  #body
]

// ---- front matter ---------------------------------------------------------------------------------------------
#page(header: none, footer: none)[
  #align(center + horizon)[
    #text(font: head-fonts, weight: "bold", size: 26pt, fill: accent)[#cfg.title] \ #v(0.3em)
    #text(font: head-fonts, size: 12pt)[#cfg.subtitle]
  ]
]
#page(header: none, footer: none)[
  #set text(size: 8.5pt)
  #v(1fr)
  #cfg.copyright
]
#page(header: none)[
  #set text(font: head-fonts)
  #text(size: 18pt, weight: "bold", fill: accent)[#cfg.tocTitle]
  #v(0.3in)
  #outline(title: none, indent: 1em)
]

// ---- body -----------------------------------------------------------------------------------------------------
#for ch in cfg.chapters [
  = #ch.title
  #for (i, p) in ch.paragraphs.enumerate() [
    #if i == 0 { dropcap(p) } else { p }
    #parbreak()
    #if i == 1 { callout(cfg.calloutTitle, ch.callout) }
  ]
  #for sec in ch.sections [
    == #sec.title
    #for p in sec.paragraphs [ #p #parbreak() ]
  ]
]

// ---- full-bleed art page (exercises image resolution + bleed) ----------------------------------------------------
#if cfg.artPage {
  page(margin: 0pt, header: none, footer: none)[
    #place(top + left, image("art.jpg", width: 100%, height: 100%, fit: "cover"))
  ]
}
