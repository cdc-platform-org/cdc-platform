// Book Studio — KDP full-wrap cover template (Phase A0 spike): back | spine | front with 0.125 in bleed on all sides.
// All dimensions come from cfg.json (kdpSpecs.ts). Spine text is drawn only when cfg.spineText is true (>= 79 pages).
// The barcode zone is a plain white 2 x 1.2 in box so KDP's ISBN label prints on clean paper.
#let cfg = json("cfg.json")
#let head-fonts = ("FiraGO",)
#let body-fonts = ("Literata", "Noto Serif Georgian")
#let in2pt(x) = x * 1in

#set page(width: in2pt(cfg.widthIn), height: in2pt(cfg.heightIn), margin: 0pt)
#set text(font: body-fonts, lang: cfg.lang, fill: white)

#place(top + left, image("cover-art.jpg", width: 100%, height: 100%, fit: "cover"))

// spine tint (keeps spine text legible whatever the art does)
#place(top + left, dx: in2pt(cfg.bleedIn + cfg.backTrimWidthIn), dy: 0pt,
  rect(width: in2pt(cfg.spineIn), height: 100%, fill: rgb("#2b1d52").transparentize(15%)))

// back cover: blurb, safe zone 0.375 in inside trim
#place(top + left, dx: in2pt(cfg.bleedIn + 0.375), dy: in2pt(cfg.bleedIn + 0.6),
  block(width: in2pt(cfg.backTrimWidthIn - 0.75), [
    #set par(justify: true, leading: 0.6em)
    #text(font: head-fonts, weight: "bold", size: 14pt)[#cfg.backHeadline] \ #v(0.4em)
    #text(size: 10.5pt)[#cfg.backBlurb]
  ]))

// barcode zone (origin bottom-left in cfg -> convert to top-left)
#place(top + left, dx: in2pt(cfg.barcode.xIn), dy: in2pt(cfg.heightIn - cfg.barcode.yIn - cfg.barcode.heightIn),
  rect(width: in2pt(cfg.barcode.widthIn), height: in2pt(cfg.barcode.heightIn), fill: white))

// front cover: title block centred in the front trim area
#place(top + left, dx: in2pt(cfg.bleedIn + cfg.backTrimWidthIn + cfg.spineIn + 0.4), dy: in2pt(cfg.bleedIn + 1.6),
  block(width: in2pt(cfg.frontTrimWidthIn - 0.8), align(center, [
    #text(font: head-fonts, weight: "bold", size: 30pt)[#cfg.title] \ #v(0.5em)
    #text(font: head-fonts, size: 13pt)[#cfg.subtitle] \ #v(1fr)
  ])))
#place(bottom + left, dx: in2pt(cfg.bleedIn + cfg.backTrimWidthIn + cfg.spineIn + 0.4), dy: in2pt(-(cfg.bleedIn + 0.6)),
  block(width: in2pt(cfg.frontTrimWidthIn - 0.8), align(center, text(font: head-fonts, size: 12pt)[#cfg.author])))

// spine text: only on books of 79+ pages, 0.0625 in clear of both spine edges
#if cfg.spineText {
  place(top + left, dx: in2pt(cfg.bleedIn + cfg.backTrimWidthIn), dy: 0pt,
    block(width: in2pt(cfg.spineIn), height: 100%,
      align(center + horizon, rotate(90deg, reflow: true, text(font: head-fonts, weight: "bold", size: 11pt)[#cfg.title #h(1.2em) #cfg.author]))))
}
