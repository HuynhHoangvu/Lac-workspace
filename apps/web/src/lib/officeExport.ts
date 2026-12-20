import pptxgenjs from "pptxgenjs";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import type { Slide, SlideDeck } from "./slides";

/**
 * Export a SlideDeck into a native Microsoft PowerPoint (.pptx) file.
 */
export async function exportDeckToPptx(deck: SlideDeck, slides: Slide[]) {
  const pptx = new pptxgenjs();
  pptx.title = deck.title;
  pptx.layout = deck.aspect_ratio === "4:3" ? "LAYOUT_4x3" : "LAYOUT_16x9";

  slides.forEach((slide, idx) => {
    const s = pptx.addSlide();

    // Background color
    const bgVal = slide.background?.value || "#ffffff";
    const isDark = bgVal === "#000000" || bgVal === "#0a0a0a" || bgVal.startsWith("#1");
    const textColor = isDark ? "FFFFFF" : "1E293B";
    const subColor = isDark ? "94A3B8" : "64748B";

    if (bgVal.startsWith("#")) {
      s.background = { color: bgVal.replace("#", "") };
    }

    // Title
    if (slide.title) {
      s.addText(slide.title, {
        x: 0.8,
        y: 0.8,
        w: "85%",
        h: 1.0,
        fontSize: slide.layout === "title_slide" ? 36 : 26,
        bold: true,
        color: textColor,
        fontFace: "Calibri",
      });
    }

    // Subtitle
    if (slide.subtitle) {
      s.addText(slide.subtitle, {
        x: 0.8,
        y: slide.layout === "title_slide" ? 2.0 : 1.7,
        w: "85%",
        h: 0.8,
        fontSize: slide.layout === "title_slide" ? 20 : 15,
        color: subColor,
        fontFace: "Calibri",
      });
    }

    // Content based on layout
    const content = slide.content as Record<string, unknown> | undefined;
    if (slide.layout === "bullets" && content?.bullets) {
      const bullets = Array.isArray(content.bullets) ? content.bullets : [];
      const bulletItems = bullets.map((b) => ({
        text: String(b),
        options: { fontSize: 16, color: textColor, bullet: true, breakLine: true },
      }));
      if (bulletItems.length > 0) {
        s.addText(bulletItems, {
          x: 0.8,
          y: 2.5,
          w: "85%",
          h: 3.5,
          fontFace: "Calibri",
        });
      }
    } else if (slide.layout === "two_columns") {
      const col1 = String(content?.col1 || "");
      const col2 = String(content?.col2 || "");
      s.addText(col1, {
        x: 0.8,
        y: 2.5,
        w: "40%",
        h: 3.5,
        fontSize: 15,
        color: textColor,
        fontFace: "Calibri",
      });
      s.addText(col2, {
        x: 5.5,
        y: 2.5,
        w: "40%",
        h: 3.5,
        fontSize: 15,
        color: textColor,
        fontFace: "Calibri",
      });
    } else if (slide.layout === "metric_highlight") {
      const metric = String(content?.metric || "100%");
      const label = String(content?.metric_label || "Chỉ số trọng tâm");
      s.addText(metric, {
        x: 0.8,
        y: 2.4,
        w: "85%",
        h: 1.5,
        fontSize: 54,
        bold: true,
        color: isDark ? "38BDF8" : "0F172A",
        fontFace: "Calibri",
      });
      s.addText(label, {
        x: 0.8,
        y: 3.8,
        w: "85%",
        h: 0.8,
        fontSize: 18,
        color: subColor,
        fontFace: "Calibri",
      });
    } else if (slide.layout === "quote") {
      const quoteText = String(content?.quote || "");
      const author = String(content?.author || "");
      s.addText(`"${quoteText}"`, {
        x: 1.2,
        y: 2.4,
        w: "80%",
        h: 2.0,
        fontSize: 22,
        italic: true,
        color: textColor,
        fontFace: "Calibri",
      });
      if (author) {
        s.addText(`— ${author}`, {
          x: 1.2,
          y: 4.2,
          w: "80%",
          h: 0.6,
          fontSize: 16,
          bold: true,
          color: subColor,
          fontFace: "Calibri",
        });
      }
    }

    // Slide footer
    s.addText(`Trang ${idx + 1} | ${deck.title}`, {
      x: 0.8,
      y: 6.8,
      w: "85%",
      h: 0.4,
      fontSize: 10,
      color: "94A3B8",
      fontFace: "Calibri",
    });
  });

  const filename = `${deck.title.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]/g, "_")}.pptx`;
  await pptx.writeFile({ fileName: filename });
}

/**
 * Export HTML / Rich Text from DocEditor into a real Microsoft Word (.docx) file.
 */
export async function exportDocToWord(title: string, htmlContent: string) {
  // Parse paragraphs from HTML content
  const tempEl = document.createElement("div");
  tempEl.innerHTML = htmlContent;

  const docParagraphs: Paragraph[] = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 300 },
    }),
  ];

  const elements = Array.from(tempEl.children);
  if (elements.length === 0) {
    const text = tempEl.innerText || "";
    if (text) {
      docParagraphs.push(
        new Paragraph({
          children: [new TextRun({ text, font: "Calibri", size: 24 })],
          spacing: { after: 150 },
        })
      );
    }
  } else {
    for (const el of elements) {
      const tag = el.tagName.toLowerCase();
      const text = el.textContent || "";
      if (!text.trim()) continue;

      if (tag === "h1") {
        docParagraphs.push(
          new Paragraph({
            text,
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 200, after: 120 },
          })
        );
      } else if (tag === "h2") {
        docParagraphs.push(
          new Paragraph({
            text,
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 100 },
          })
        );
      } else if (tag === "h3") {
        docParagraphs.push(
          new Paragraph({
            text,
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 80 },
          })
        );
      } else if (tag === "ul" || tag === "ol") {
        const lis = Array.from(el.querySelectorAll("li"));
        for (const li of lis) {
          docParagraphs.push(
            new Paragraph({
              children: [new TextRun({ text: li.textContent || "", font: "Calibri", size: 24 })],
              bullet: tag === "ul" ? { level: 0 } : undefined,
              spacing: { after: 80 },
            })
          );
        }
      } else {
        docParagraphs.push(
          new Paragraph({
            children: [new TextRun({ text, font: "Calibri", size: 24 })],
            spacing: { after: 120, line: 276 },
          })
        );
      }
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1440, // 1 inch = 1440 twips
              right: 1440,
              bottom: 1440,
              left: 1440,
            },
          },
        },
        children: docParagraphs,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]/g, "_") || "Tai_lieu"}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
